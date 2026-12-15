"use server";
import { addWorkdays, backSchedule, OUTSOURCED_DEFAULT_MINUTES } from "@mes/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { friendlyError, kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const changesSchema = z
  .array(z.object({ id: z.string().uuid(), start: day, end: day }).refine((c) => c.end >= c.start))
  .min(1)
  .max(500);

/** S32 [변경사항 저장]: 끌어서 바꾼 계획 날짜 */
export async function saveSchedule(changes: { id: string; start: string; end: string }[]): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = changesSchema.safeParse(changes);
  if (!parsed.success) return { error: t("schedule.badDates") };
  const supabase = await createClient();
  const molds = new Set<string>();
  for (const c of parsed.data) {
    const { data, error } = await supabase
      .from("mold_tasks")
      .update({ planned_start: c.start, planned_end: c.end })
      .eq("id", c.id)
      .eq("company_id", ctx.company.id)
      .in("status", ["waiting", "in_progress", "paused"])
      .select("mold_id")
      .maybeSingle();
    if (error) return { error: friendlyError(error) };
    if (data) molds.add(data.mold_id as string);
  }
  await recalcMolds(ctx.company.id, [...molds]);
  refresh();
  return { ok: true, message: t("schedule.saved", { n: parsed.data.length }) };
}

/** S32 [선택 금형 일정 다시 계산]: 안 끝난 공정만 납기에서 다시 역산 (D-022) */
export async function rescheduleMolds(moldIds: string[]): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const ids = z.array(z.string().uuid()).min(1).max(100).safeParse(moldIds);
  if (!ids.success) return { error: t("schedule.pickMolds") };
  const supabase = await createClient();
  const cal = calendarOf(ctx.company);
  const today = kstToday();
  const { data: molds } = await supabase.from("molds").select("id,mold_no,due_date").eq("company_id", ctx.company.id).in("id", ids.data);
  const noDue: string[] = [];
  let changed = 0;
  for (const m of molds ?? []) {
    if (!m.due_date) {
      noDue.push(m.mold_no as string);
      continue;
    }
    const { data: tasks } = await supabase
      .from("mold_tasks")
      .select("id,planned_minutes,is_outsourced")
      .eq("company_id", ctx.company.id)
      .eq("mold_id", m.id)
      .in("status", ["waiting", "in_progress", "paused"])
      .order("seq");
    if (!tasks?.length) continue;
    const plan = backSchedule(
      tasks.map((x) => ({ key: x.id as string, minutes: x.planned_minutes ?? (x.is_outsourced ? OUTSOURCED_DEFAULT_MINUTES : 0), gapDays: 0 })),
      m.due_date as string,
      today,
      cal,
      ctx.company.due_buffer_days ?? 2,
    );
    for (const s of plan.steps) {
      const { error } = await supabase
        .from("mold_tasks")
        .update({ planned_start: s.start, planned_end: s.end })
        .eq("id", s.key)
        .eq("company_id", ctx.company.id);
      if (error) return { error: friendlyError(error) };
      changed++;
    }
  }
  await recalcMolds(ctx.company.id, ids.data);
  refresh();
  if (noDue.length) return { ok: true, message: t("schedule.rescheduledNoDue", { n: changed, molds: noDue.join(", ") }) };
  return { ok: true, message: t("schedule.rescheduled", { n: changed }) };
}

/* ───────── S34 작업지시 ───────── */

/** 공정 카드를 작업자에게 배정(지시일 = 그 날짜) 또는 배정 해제 */
export async function assignTask(taskId: string, workerId: string | null, date: string): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  if (!z.string().uuid().safeParse(taskId).success || !day.safeParse(date).success) return { error: t("common.inputCheck") };
  if (workerId !== null && !z.string().uuid().safeParse(workerId).success) return { error: t("common.inputCheck") };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("mold_tasks")
    .update({ assignee_worker_id: workerId, dispatch_date: workerId ? date : null })
    .eq("id", taskId)
    .eq("company_id", ctx.company.id)
    .in("status", ["waiting", "in_progress", "paused"])
    .select("id")
    .maybeSingle();
  if (error) return { error: friendlyError(error) };
  if (!data) return { error: t("shop.taskClosed") };
  refresh();
  return { ok: true };
}

/** [어제 미완료 공정 가져오기]: 앞 근무일에 지시됐는데 안 끝난 공정을 오늘로 */
export async function carryOverTasks(date: string): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  if (!day.safeParse(date).success) return { error: t("common.inputCheck") };
  const cal = calendarOf(ctx.company);
  const prev = addWorkdays(date, -1, cal);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("mold_tasks")
    .update({ dispatch_date: date })
    .eq("company_id", ctx.company.id)
    .lt("dispatch_date", date)
    .gte("dispatch_date", prev)
    .not("assignee_worker_id", "is", null)
    .in("status", ["waiting", "in_progress", "paused"])
    .select("id");
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("dispatch.carried", { n: data?.length ?? 0 }) };
}
