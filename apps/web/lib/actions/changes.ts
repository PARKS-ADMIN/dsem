"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { getMoldTaskOptions } from "@/lib/data/changes";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import { CHANGE_REQUESTERS, CHANGE_STATUSES, CHANGE_TYPES, type ActionState, type ChangeRequester, type ChangeStatus, type ChangeType } from "@/lib/types";

const uuidOrEmpty = z.string().uuid().or(z.literal(""));
const intOrEmpty = (max: number) => z.union([z.literal(""), z.number().int().min(0).max(max)]);

const changeSchema = z
  .object({
    id: uuidOrEmpty,
    mold_id: z.string().uuid({ message: t("changes.moldRequired") }),
    type: z.enum(CHANGE_TYPES as [ChangeType, ...ChangeType[]]),
    title: z.string().trim().min(1, t("changes.titleRequired")).max(200),
    description: z.string().trim().max(4000),
    requester: z.enum(CHANGE_REQUESTERS as [ChangeRequester, ...ChangeRequester[]]),
    requested_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tryout_round: intOrEmpty(99),
    task_id: uuidOrEmpty,
    defect_type_id: uuidOrEmpty,
    revision: z.string().trim().max(50),
    est_minutes: intOrEmpty(1_000_000),
    est_cost: intOrEmpty(100_000_000_000),
    billable: z.boolean(),
    bill_amount: intOrEmpty(100_000_000_000),
    billed: z.boolean(),
    status: z.enum(CHANGE_STATUSES as [ChangeStatus, ...ChangeStatus[]]),
    assignee_user_id: uuidOrEmpty,
  })
  .refine((v) => v.type !== "tryout_issue" || v.tryout_round !== "", { message: t("changes.roundRequired") });

/** S61 변경 저장 (새로 만들기·고치기) */
export async function saveChange(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let v: z.infer<typeof changeSchema>;
  try {
    const parsed = changeSchema.safeParse(JSON.parse(String(formData.get("payload") ?? "{}")));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.inputCheck") };
    v = parsed.data;
  } catch {
    return { error: t("common.inputCheck") };
  }
  const { id, ...p } = v;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_change_record", { p_company_id: ctx.company.id, p_id: id || null, p });
  if (error) return { error: friendlyError(error) };
  redirect(`/changes/${data as string}?done=saved`);
}

/** [재작업 공정 추가] — 금형 공정 맨 뒤에 붙고 이 변경과 연결 */
export async function addReworkTask(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  const processId = String(formData.get("process_id") ?? "");
  const minutes = Math.max(0, Math.round(Number(formData.get("hours") || 0) * 60));
  if (!z.string().uuid().safeParse(id).success) redirect("/changes");
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_rework_task", { p_change_id: id, p_process_id: processId || null, p_minutes: minutes });
  if (error) redirect(`/changes/${id}?error=rework`);
  const { data } = await supabase.from("change_records").select("mold_id").eq("id", id).eq("company_id", ctx.company.id).single();
  if (data?.mold_id) await recalcMolds(ctx.company.id, [data.mold_id as string]);
  redirect(`/changes/${id}?done=rework`);
}

/** [완료 처리] */
export async function completeChange(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const id = String(formData.get("id"));
  if (!z.string().uuid().safeParse(id).success) redirect("/changes");
  const supabase = await createClient();
  const { error } = await supabase
    .from("change_records")
    .update({ status: "done", done_at: new Date().toISOString() })
    .eq("id", id)
    .eq("company_id", ctx.company.id);
  if (error) redirect(`/changes/${id}?error=done`);
  redirect(`/changes/${id}?done=done`);
}

/** 금형을 바꾸면 관련 공정 목록을 다시 불러온다 */
export async function loadChangeTasks(moldId: string) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  if (!z.string().uuid().safeParse(moldId).success) return [];
  return getMoldTaskOptions(ctx.company.id, moldId);
}
