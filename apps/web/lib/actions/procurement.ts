"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import { PO_TYPES, type ActionState, type PoType } from "@/lib/types";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuidOrEmpty = z.string().uuid().or(z.literal(""));

const poSchema = z.object({
  id: uuidOrEmpty,
  type: z.enum(PO_TYPES as [PoType, ...PoType[]]),
  supplier_id: z.string().uuid({ message: t("procurement.supplierRequired") }),
  mold_id: uuidOrEmpty,
  order_date: date,
  due_date: date.or(z.literal("")),
  memo: z.string().trim().max(1000),
  confirm: z.boolean(),
  items: z
    .array(
      z.object({
        part_id: uuidOrEmpty,
        task_id: uuidOrEmpty,
        description: z.string().trim().min(1, t("procurement.itemNameRequired")).max(200),
        spec: z.string().trim().max(200),
        qty: z.number().positive(t("procurement.qtyRequired")).max(1_000_000),
        unit_price: z.number().int().min(0).max(100_000_000_000),
      }),
    )
    .min(1, t("procurement.itemsRequired"))
    .max(200),
});

/** S53 발주 저장 (작성 상태). confirm 이면 저장 후 바로 발주 확정 */
export async function savePurchaseOrder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof poSchema>;
  try {
    const parsed = poSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  const { id, items, confirm, ...po } = v;
  const { data, error } = await supabase.rpc("save_purchase_order", {
    p_company_id: ctx.company.id,
    p_po_id: id || null,
    p_po: po,
    p_items: items,
  });
  if (error) return { error: friendlyError(error) };
  const poId = data as string;
  if (confirm) {
    const { error: e2 } = await supabase.rpc("confirm_purchase_order", { p_po_id: poId });
    if (e2) redirect(`/procurement/${poId}?error=confirm`);
    if (v.mold_id) await recalcMolds(ctx.company.id, [v.mold_id]);
    redirect(`/procurement/${poId}?done=confirmed`);
  }
  redirect(`/procurement/${poId}?done=saved`);
}

/** [발주 확정] */
export async function confirmPurchaseOrder(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_purchase_order", { p_po_id: id });
  if (error) redirect(`/procurement/${id}?error=confirm`);
  const { data } = await supabase.from("purchase_orders").select("mold_id").eq("id", id).eq("company_id", ctx.company.id).single();
  if (data?.mold_id) await recalcMolds(ctx.company.id, [data.mold_id as string]);
  redirect(`/procurement/${id}?done=confirmed`);
}

const receiveSchema = z.object({
  id: z.string().uuid(),
  received_on: date,
  items: z.array(z.object({ id: z.string().uuid(), qty: z.number().min(0).max(1_000_000) })).max(200),
});

/** [입고 처리] — 품목별 이번 입고 수량 */
export async function receivePurchaseOrder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof receiveSchema>;
  try {
    const parsed = receiveSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  if (!v.items.some((i) => i.qty > 0)) return { error: t("procurement.receiveNone") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_purchase_order", {
    p_po_id: v.id,
    p_received_on: v.received_on,
    p_items: v.items.filter((i) => i.qty > 0),
  });
  if (error) return { error: friendlyError(error) };
  // 외주 공정이 끝났으면 그 금형 진척률을 다시 계산
  const molds = (data as string[] | null) ?? [];
  if (molds.length) await recalcMolds(ctx.company.id, molds);
  refresh();
  return { ok: true, message: t("procurement.received") };
}

/** [발주 취소] */
export async function cancelPurchaseOrder(formData: FormData): Promise<void> {
  await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_purchase_order", { p_po_id: id });
  redirect(`/procurement/${id}?${error ? "error=cancel" : "done=cancelled"}`);
}

/** 금형을 바꿨을 때 품목 연결 목록(부품·공정) 다시 받기 */
export async function loadMoldLinks(moldId: string) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  if (!z.string().uuid().safeParse(moldId).success) return { parts: [], tasks: [] };
  const { getMoldLinkOptions } = await import("@/lib/data/procurement");
  return getMoldLinkOptions(ctx.company.id, moldId);
}
