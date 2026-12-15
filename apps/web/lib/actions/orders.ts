"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import { DIE_TYPES, ORDER_STATUSES, type ActionState, type DieType, type OrderStatus } from "@/lib/types";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const amount = z.number().int().min(0).max(1_000_000_000_000);

const orderSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  customer_id: z.string().uuid({ message: t("orders.customerRequired") }),
  order_date: date,
  project_name: z.string().trim().max(100),
  part_no: z.string().trim().max(60),
  part_name: z.string().trim().min(1, t("orders.partNameRequired")).max(100),
  due_date: date.or(z.literal("")).refine((v) => v !== "", t("orders.dueRequired")),
  amount,
  memo: z.string().trim().max(1000),
  status: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]).optional(),
  molds: z
    .array(
      z.object({
        id: z.string().uuid().optional().or(z.literal("")),
        op_no: z.string().trim().max(20),
        die_type: z.enum(DIE_TYPES as [DieType, ...DieType[]]),
        name: z.string().trim().max(100),
        amount,
      }),
    )
    .max(50),
});

/** S21 수주 등록·수정 — 수주와 금형을 한 번에 저장 (DB 함수 save_order) */
export async function saveOrder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof orderSchema>;
  try {
    const parsed = orderSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  const { molds, id, ...order } = v;
  const { data, error } = await supabase.rpc("save_order", {
    p_company_id: ctx.company.id,
    p_order_id: id || null,
    p_order: order,
    p_molds: molds.map((m) => ({ ...m, id: m.id || null })),
  });
  if (error) return { error: friendlyError(error) };
  // 납기가 바뀌었을 수 있으니 이 수주의 금형 신호등을 다시 계산
  const { data: ms } = await supabase.from("molds").select("id").eq("order_id", data as string).eq("company_id", ctx.company.id);
  await recalcMolds(ctx.company.id, (ms ?? []).map((m) => m.id as string));
  redirect(`/orders/${data as string}?saved=1`);
}

/** 수주 상태만 바꾸기 (상세 화면 [수주 취소] 등) */
export async function setOrderStatus(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const status = String(formData.get("status")) as OrderStatus;
  if (!ORDER_STATUSES.includes(status)) return;
  const supabase = await createClient();
  const orderId = String(formData.get("order_id"));
  await supabase.from("orders").update({ status }).eq("id", orderId).eq("company_id", ctx.company.id);
  // 수주를 취소하면 아직 끝나지 않은 금형도 취소 (지우지 않음)
  if (status === "cancelled") {
    await supabase
      .from("molds")
      .update({ status: "cancelled" })
      .eq("order_id", orderId)
      .eq("company_id", ctx.company.id)
      .not("status", "in", "(done,delivered,cancelled)");
  }
  refresh();
}
