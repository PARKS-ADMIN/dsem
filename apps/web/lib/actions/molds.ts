"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import {
  DIE_TYPES,
  MOLD_STATUSES,
  PART_SOURCES,
  PART_STATUSES,
  type ActionState,
  type DieType,
  type MoldStatus,
  type PartSource,
  type PartStatus,
} from "@/lib/types";

const ALL_STATUSES = [...MOLD_STATUSES, "cancelled"] as unknown as [MoldStatus, ...MoldStatus[]];
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal(""));
const optText = (max: number) => z.string().trim().max(max);
// 빈칸은 '값 없음' 이다. 0 으로 바꾸면 안 된다 (DECISIONS D-006)
const optNumber = z.union([z.literal(""), z.number().min(0).max(1e12)]);

const infoSchema = z.object({
  id: z.string().uuid(),
  op_no: optText(20),
  name: z.string().trim().min(1).max(100),
  die_type: z.enum(DIE_TYPES as [DieType, ...DieType[]]),
  size_text: optText(100),
  weight_kg: optNumber,
  material: optText(100),
  planned_start: date,
  due_date: date,
  memo: optText(2000),
  contract_amount: optNumber.optional(),
  target_cost: optNumber.optional(),
});

/** S31 개요 탭 [저장] */
export async function saveMoldInfo(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof infoSchema>;
  try {
    const parsed = infoSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("molds")
    .update({
      op_no: v.op_no ? v.op_no.toUpperCase() : null,
      name: v.name,
      die_type: v.die_type,
      size_text: v.size_text || null,
      weight_kg: v.weight_kg === "" ? null : v.weight_kg,
      material: v.material || null,
      planned_start: v.planned_start || null,
      due_date: v.due_date || null,
      memo: v.memo || null,
    })
    .eq("id", v.id)
    .eq("company_id", ctx.company.id);
  if (error) return { error: friendlyError(error) };

  if (v.contract_amount !== undefined || v.target_cost !== undefined) {
    const { error: fErr } = await supabase.from("mold_finance").upsert({
      mold_id: v.id,
      company_id: ctx.company.id,
      contract_amount: v.contract_amount === "" || v.contract_amount === undefined ? 0 : Math.round(v.contract_amount),
      target_cost: v.target_cost === "" || v.target_cost === undefined ? null : Math.round(v.target_cost),
    });
    if (fErr) return { error: friendlyError(fErr) };
  }
  await recalcMolds(ctx.company.id, [v.id]);
  refresh();
  return { ok: true, message: t("common.saved") };
}

/** 상단 상태·담당자 선택, 칸반 끌어 놓기 */
export async function setMoldField(moldId: string, patch: { status?: MoldStatus; manager_user_id?: string | null }): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const values: Record<string, unknown> = {};
  if (patch.status !== undefined) {
    if (!ALL_STATUSES.includes(patch.status)) return { error: t("common.inputCheck") };
    // 취소는 관리자만 ([취소 처리] 버튼)
    if (patch.status === "cancelled" && ctx.role !== "admin") return { error: t("common.noPermission") };
    values.status = patch.status;
  }
  if (patch.manager_user_id !== undefined) {
    if (patch.manager_user_id !== null && !z.string().uuid().safeParse(patch.manager_user_id).success) return { error: t("common.inputCheck") };
    values.manager_user_id = patch.manager_user_id;
  }
  if (Object.keys(values).length === 0) return { ok: true };
  const supabase = await createClient();
  const { data, error } = await supabase.from("molds").update(values).eq("id", moldId).eq("company_id", ctx.company.id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data || data.length === 0) return { error: t("common.noPermission") };
  if (values.status) await recalcMolds(ctx.company.id, [moldId]);
  refresh();
  return { ok: true, message: t("common.saved") };
}

const partSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  part_no: optText(60),
  name: optText(100),
  material: optText(60),
  spec: optText(100),
  qty: z.union([z.literal(""), z.number().min(0).max(1e9)]),
  source: z.enum(PART_SOURCES as [PartSource, ...PartSource[]]),
  status: z.enum(PART_STATUSES as [PartStatus, ...PartStatus[]]),
});

/** S31 파트리스트 탭 [저장] — 표 전체를 한 번에 (DB 함수 save_mold_parts) */
export async function saveParts(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin", "manager"] });
  const moldId = String(formData.get("mold_id") ?? "");
  let rows: z.infer<typeof partSchema>[];
  try {
    rows = z.array(partSchema).max(2000).parse(JSON.parse(String(formData.get("rows") ?? "[]")));
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_mold_parts", {
    p_mold_id: moldId,
    p_rows: rows.map((r) => ({ ...r, id: r.id || null, qty: r.qty === "" ? 1 : r.qty })),
  });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("molds.parts.saved", { n: Number(data ?? 0) }) };
}

/** [복제해서 새 금형] */
export async function cloneMold(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clone_mold", {
    p_mold_id: String(formData.get("mold_id") ?? ""),
    p_order_id: String(formData.get("order_id") ?? "") || null,
  });
  if (error) return { error: friendlyError(error) };
  redirect(`/molds/${data as string}?cloned=1`);
}

/** [취소 처리] (관리자) — 지우지 않고 상태만 '취소' */
export async function cancelMold(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin"] });
  const supabase = await createClient();
  await supabase.from("molds").update({ status: "cancelled" }).eq("id", String(formData.get("mold_id"))).eq("company_id", ctx.company.id);
  refresh();
}

const newMoldSchema = z.object({
  order_id: z.string().uuid(),
  op_no: optText(20),
  die_type: z.enum(DIE_TYPES as [DieType, ...DieType[]]),
  name: optText(100),
  amount: z.union([z.literal(""), z.coerce.number().int().min(0).max(1e12)]),
  due_date: date,
});

/** S30 [+ 금형 등록] (수주 선택 필수) */
export async function addMold(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin", "manager"] });
  const parsed = newMoldSchema.safeParse({
    order_id: formData.get("order_id"),
    op_no: formData.get("op_no") ?? "",
    die_type: formData.get("die_type"),
    name: formData.get("name") ?? "",
    amount: formData.get("amount") ?? "",
    due_date: formData.get("due_date") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues.some((i) => i.path[0] === "order_id") ? t("molds.selectOrder") : t("common.inputCheck") };
  const { order_id, amount, ...mold } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_mold", { p_order_id: order_id, p_mold: { ...mold, amount: amount === "" ? 0 : amount } });
  if (error) return { error: friendlyError(error) };
  redirect(`/molds/${data as string}`);
}
