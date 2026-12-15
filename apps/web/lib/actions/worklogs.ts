"use server";
import { workMinutes } from "@mes/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getLogDetail, type LogDetail } from "@/lib/data/worklogs";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const iso = z.string().datetime({ offset: true });
const uuid = z.string().uuid();

/** 작업 결과에 따라 공정 상태: 정상 완료 → 완료, 그 외 대기였으면 진행 중 */
async function syncTaskStatus(supabase: Awaited<ReturnType<typeof createClient>>, companyId: string, taskId: string, result: string | null, open: boolean) {
  if (result === "done" && !open) {
    await supabase.from("mold_tasks").update({ status: "done" }).eq("company_id", companyId).eq("id", taskId).neq("status", "cancelled");
  } else {
    await supabase.from("mold_tasks").update({ status: "in_progress" }).eq("company_id", companyId).eq("id", taskId).eq("status", "waiting");
  }
}

const createSchema = z
  .object({
    taskId: uuid,
    workerId: uuid,
    equipmentId: uuid.nullable(),
    start: iso,
    end: iso.nullable(),
    result: z.enum(["done", "partial", "defect"]).nullable(),
    defectTypeId: uuid.nullable(),
    note: z.string().trim().max(1000),
  })
  .refine((v) => !v.end || Date.parse(v.end) >= Date.parse(v.start), { message: "order" })
  .refine((v) => !v.end || v.result, { message: "result" })
  .refine((v) => v.result !== "defect" || v.defectTypeId, { message: "defect" });

function issue(e: z.ZodError): string {
  const m = e.issues[0]?.message;
  if (m === "order") return t("shop.finish.endBeforeStart");
  if (m === "result") return t("shop.finish.pickResult");
  if (m === "defect") return t("shop.finish.pickDefect");
  return t("common.inputCheck");
}

/** S43 [+ 대리 입력] (입력 방법 = PC) */
export async function createWorkLog(input: z.infer<typeof createSchema>): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { error: issue(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: task } = await supabase.from("mold_tasks").select("id,mold_id,status").eq("company_id", ctx.company.id).eq("id", v.taskId).maybeSingle();
  if (!task || task.status === "cancelled") return { error: t("shop.taskClosed") };
  const minutes = v.end ? workMinutes(v.start, v.end, calendarOf(ctx.company), 0) : null;
  const { error } = await supabase.from("work_logs").insert({
    company_id: ctx.company.id,
    mold_task_id: v.taskId,
    mold_id: task.mold_id,
    worker_id: v.workerId,
    equipment_id: v.equipmentId,
    started_at: v.start,
    ended_at: v.end,
    work_minutes: minutes,
    result: v.end ? v.result : null,
    defect_type_id: v.result === "defect" ? v.defectTypeId : null,
    note: v.note || null,
    source: "pc",
  });
  if (error) {
    if (error.code === "23505") return { error: t("workLogs.alreadyOpen") };
    return { error: friendlyError(error) };
  }
  await syncTaskStatus(supabase, ctx.company.id, v.taskId, v.result, !v.end);
  await recalcMolds(ctx.company.id, [task.mold_id as string]);
  refresh();
  return { ok: true, message: t("workLogs.created") };
}

const updateSchema = z
  .object({
    id: uuid,
    start: iso,
    end: iso.nullable(),
    result: z.enum(["done", "partial", "defect"]).nullable(),
    defectTypeId: uuid.nullable(),
    equipmentId: uuid.nullable(),
    note: z.string().trim().max(1000),
    reason: z.string().trim().max(200),
  })
  .refine((v) => !v.end || Date.parse(v.end) >= Date.parse(v.start), { message: "order" })
  .refine((v) => !v.end || v.result, { message: "result" })
  .refine((v) => v.result !== "defect" || v.defectTypeId, { message: "defect" });

/** 상세 패널 [저장]: 시각을 바꾸면 사유 필수, '시각 수정됨' 표시. 진행 중 기록에 종료를 넣으면 닫힌다 */
export async function updateWorkLog(input: z.infer<typeof updateSchema>): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: issue(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: log } = await supabase
    .from("work_logs")
    .select("id,mold_id,mold_task_id,started_at,ended_at,approved_at")
    .eq("company_id", ctx.company.id)
    .eq("id", v.id)
    .maybeSingle();
  if (!log) return { error: t("common.noPermission") };
  const timeChanged = Date.parse(log.started_at) !== Date.parse(v.start) || (log.ended_at ? !v.end || Date.parse(log.ended_at) !== Date.parse(v.end) : false);
  if (timeChanged && !v.reason) return { error: t("shop.finish.reasonRequired") };
  if (log.ended_at && !v.end) return { error: t("workLogs.cannotReopen") };

  let paused = 0;
  if (v.end) {
    // 열린 일시정지는 종료 시각에 닫고, 범위 안 일시정지 합
    await supabase.from("work_log_pauses").update({ resumed_at: v.end }).eq("company_id", ctx.company.id).eq("work_log_id", v.id).is("resumed_at", null);
    const { data: pauses } = await supabase.from("work_log_pauses").select("paused_at,resumed_at").eq("company_id", ctx.company.id).eq("work_log_id", v.id);
    const s = Date.parse(v.start);
    const e = Date.parse(v.end);
    for (const p of pauses ?? []) {
      const a = Math.max(s, Date.parse(p.paused_at));
      const b = Math.min(e, Date.parse(p.resumed_at ?? v.end));
      if (b > a) paused += (b - a) / 60_000;
    }
  }
  const patch: Record<string, unknown> = {
    started_at: v.start,
    ended_at: v.end,
    paused_minutes: Math.round(paused),
    work_minutes: v.end ? workMinutes(v.start, v.end, calendarOf(ctx.company), Math.round(paused)) : null,
    result: v.end ? v.result : null,
    defect_type_id: v.result === "defect" ? v.defectTypeId : null,
    equipment_id: v.equipmentId,
    note: v.note || null,
  };
  if (timeChanged) {
    patch.time_edited = true;
    patch.edit_reason = v.reason;
  }
  // 고치면 승인을 다시 받아야 한다
  if (log.approved_at) {
    patch.approved_at = null;
    patch.approved_by = null;
  }
  const { error } = await supabase.from("work_logs").update(patch).eq("company_id", ctx.company.id).eq("id", v.id);
  if (error) return { error: friendlyError(error) };
  await syncTaskStatus(supabase, ctx.company.id, log.mold_task_id as string, v.end ? v.result : null, !v.end);
  await recalcMolds(ctx.company.id, [log.mold_id as string]);
  refresh();
  return { ok: true, message: t("common.saved") };
}

/** [선택 승인]: 끝난 기록만 */
export async function approveWorkLogs(ids: string[]): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = z.array(uuid).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { error: t("workLogs.pickRows") };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_logs")
    .update({ approved_by: ctx.userId, approved_at: new Date().toISOString() })
    .eq("company_id", ctx.company.id)
    .in("id", parsed.data)
    .not("ended_at", "is", null)
    .is("approved_at", null)
    .select("id");
  if (error) return { error: friendlyError(error) };
  refresh();
  const n = data?.length ?? 0;
  const skipped = parsed.data.length - n;
  return { ok: true, message: skipped > 0 ? t("workLogs.approvedSkip", { n, skip: skipped }) : t("workLogs.approved", { n }) };
}

/** 상세 패널 열 때: 사진·변경 기록 */
export async function loadLogDetail(logId: string): Promise<LogDetail | null> {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  if (!uuid.safeParse(logId).success) return null;
  return getLogDetail(ctx.company.id, logId);
}
