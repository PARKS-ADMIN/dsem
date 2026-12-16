"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const adjSchema = z.object({
  mold_id: z.string().uuid(),
  category: z.enum(["material", "outsourcing", "internal", "other"]),
  amount: z.coerce
    .number()
    .int(t("costs.amountInvalid"))
    .min(-100_000_000_000)
    .max(100_000_000_000)
    .refine((n) => n !== 0, t("costs.amountInvalid")),
  cost_date: date,
  memo: z.string().trim().min(1, t("costs.memoRequired")).max(200),
});

/** S71 [기타 비용 추가] */
export async function addCostAdjustment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = adjSchema.safeParse({
    mold_id: formData.get("mold_id"),
    category: formData.get("category"),
    amount: formData.get("amount") || "x",
    cost_date: formData.get("cost_date"),
    memo: formData.get("memo") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
  const supabase = await createClient();
  const { error } = await supabase.from("cost_adjustments").insert({ company_id: ctx.company.id, ...parsed.data });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("costs.adjAdded") };
}

/** 기타 비용 삭제 */
export async function deleteCostAdjustment(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  if (!z.string().uuid().safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from("cost_adjustments").delete().eq("id", id).eq("company_id", ctx.company.id);
  refresh();
}

const rateRows = z
  .array(
    z.object({
      target_type: z.enum(["company", "process", "equipment"]),
      target_id: z.string().uuid().or(z.literal("")),
      rate: z.number().int().min(0).max(10_000_000),
      from: date,
    }),
  )
  .max(500);

/** S72 임률 [저장]: 새 값을 넣은 줄만, 적용 시작일부터 */
export async function saveRates(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let rows: z.infer<typeof rateRows>;
  try {
    const parsed = rateRows.safeParse(JSON.parse(String(formData.get("payload") ?? "[]")));
    if (!parsed.success) return { error: t("costs.rateInvalid") };
    rows = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  if (rows.length === 0) return { error: t("costs.rateNothing") };
  const supabase = await createClient();
  let changed = 0;
  for (const r of rows) {
    const { data, error } = await supabase.rpc("set_labor_rate", {
      p_company_id: ctx.company.id,
      p_target_type: r.target_type,
      p_target_id: r.target_id || null,
      p_rate: r.rate,
      p_from: r.from,
    });
    if (error) return { error: friendlyError(error) };
    if (data) changed += 1;
  }
  refresh();
  return { ok: true, message: changed > 0 ? t("costs.rateSaved", { n: changed }) : t("costs.rateSame") };
}
