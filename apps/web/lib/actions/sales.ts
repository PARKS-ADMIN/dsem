"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
/** 돌아갈 주소는 우리 화면만 */
const safeBack = (v: FormDataEntryValue | null, fallback: string) => {
  const s = typeof v === "string" ? v : "";
  return /^\/(orders|sales)(\/|\?|$)/.test(s) ? s : fallback;
};
const withFlag = (url: string, flag: string) => `${url}${url.includes("?") ? "&" : "?"}${flag}=1`;

const saleSchema = z.object({
  order_id: uuid.refine(Boolean, t("sales.orderRequired")),
  mold_id: uuid.or(z.literal("")),
  sales_date: date,
  supply_amount: z.coerce.number().int(t("sales.amountInvalid")).min(1, t("sales.amountInvalid")).max(1_000_000_000_000),
  vat_amount: z.coerce.number().int(t("sales.amountInvalid")).min(0, t("sales.amountInvalid")).max(100_000_000_000),
  memo: z.string().trim().max(500),
});

/** S24 매출 등록 */
export async function saveSale(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = saleSchema.safeParse({
    order_id: formData.get("order_id") || "",
    mold_id: formData.get("mold_id") ?? "",
    sales_date: formData.get("sales_date"),
    supply_amount: formData.get("supply_amount") || "x",
    vat_amount: formData.get("vat_amount") === "" ? "x" : (formData.get("vat_amount") ?? "x"),
    memo: formData.get("memo") ?? "",
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.path[0] === "order_id" ? t("sales.orderRequired") : (issue?.message ?? t("common.inputCheck")) };
  }
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("sales").insert({
    company_id: ctx.company.id,
    order_id: v.order_id,
    mold_id: v.mold_id || null,
    sales_date: v.sales_date,
    supply_amount: v.supply_amount,
    vat_amount: v.vat_amount,
    memo: v.memo || null,
  });
  if (error) return { error: friendlyError(error) };
  redirect(withFlag(safeBack(formData.get("back"), `/orders/${v.order_id}`), "sale"));
}

/** 매출 취소 (수금이 배분돼 있으면 DB 가 막는다) */
export async function cancelSale(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  if (!uuid.safeParse(id).success) return { error: t("common.inputCheck") };
  const supabase = await createClient();
  const { error } = await supabase.from("sales").update({ status: "cancelled" }).eq("id", id).eq("company_id", ctx.company.id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("sales.cancelled") };
}

const paymentSchema = z.object({
  partner_id: uuid,
  paid_on: date,
  amount: z.number().int().min(1, t("sales.amountInvalid")).max(1_000_000_000_000),
  method: z.enum(["transfer", "bill", "e_bill", "card", "cash"]),
  memo: z.string().trim().max(500),
  allocations: z.array(z.object({ sales_id: uuid, amount: z.number().int().min(0) })).max(500),
});

/** S25 수금 등록 — 수금 1건과 배분을 한 번에 (DB 함수 save_payment, 미수·수금액 넘으면 전부 취소) */
export async function savePayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof paymentSchema>;
  try {
    const parsed = paymentSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const sum = v.allocations.reduce((s, a) => s + a.amount, 0);
  if (sum > v.amount) return { error: t("sales.overPayment") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_payment", {
    p_company_id: ctx.company.id,
    p: { ...v, allocations: v.allocations.filter((a) => a.amount > 0) },
  });
  if (error) return { error: friendlyError(error) };
  redirect(withFlag(safeBack(formData.get("back"), "/sales?tab=receivables"), "paid"));
}

/** 수금 삭제 (배분도 함께 지워져 그만큼 미수로 돌아간다) */
export async function deletePayment(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  if (!uuid.safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from("payments").delete().eq("id", id).eq("company_id", ctx.company.id);
  refresh();
}

const pasteSchema = z.object({
  createCustomers: z.boolean(),
  rows: z
    .array(
      z.object({
        customer: z.string().trim().min(1).max(100),
        order_date: date,
        project_name: z.string().trim().max(100),
        part_no: z.string().trim().max(60),
        part_name: z.string().trim().min(1).max(100),
        due_date: date,
        amount: z.number().int().min(0).max(1_000_000_000_000),
      }),
    )
    .min(1)
    .max(200),
});

/** S20 [엑셀에서 붙여넣기] — 수주 여러 건을 한 번에. 줄마다 save_order 로 저장 (번호 자동) */
export async function importOrders(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof pasteSchema>;
  try {
    const parsed = pasteSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: t("orders.paste.invalid") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  const { data: partners } = await supabase.from("partners").select("id,name,is_customer").eq("company_id", ctx.company.id);
  const key = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const byName = new Map((partners ?? []).map((p) => [key(p.name as string), p as { id: string; name: string; is_customer: boolean }]));

  // 1) 고객사 확인 (없으면 새로 만들기 — 선택했을 때만)
  const missing = [...new Set(v.rows.map((r) => r.customer).filter((c) => !byName.has(key(c))))];
  if (missing.length > 0 && !v.createCustomers) return { error: t("orders.paste.missingCustomers", { names: missing.join(", ") }) };
  for (const name of missing) {
    const { data, error } = await supabase.from("partners").insert({ company_id: ctx.company.id, name, is_customer: true }).select("id,name,is_customer").single();
    if (error || !data) return { error: friendlyError(error) };
    byName.set(key(name), data as { id: string; name: string; is_customer: boolean });
  }
  // 거래처에 있지만 고객사 표시가 없으면 켠다
  const notCustomer = [...new Set(v.rows.map((r) => byName.get(key(r.customer))!).filter((p) => !p.is_customer).map((p) => p.id))];
  if (notCustomer.length > 0) await supabase.from("partners").update({ is_customer: true }).in("id", notCustomer).eq("company_id", ctx.company.id);

  // 2) 수주 저장
  let done = 0;
  for (const r of v.rows) {
    const { customer, ...order } = r;
    const { error } = await supabase.rpc("save_order", {
      p_company_id: ctx.company.id,
      p_order_id: null,
      p_order: { ...order, customer_id: byName.get(key(customer))!.id, memo: "" },
      p_molds: [],
    });
    if (error) {
      return { error: t("orders.paste.partial", { done, line: done + 1, msg: friendlyError(error) }) };
    }
    done += 1;
  }
  redirect(`/orders?imported=${done}`);
}
