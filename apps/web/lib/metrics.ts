import "server-only";
import { moldMetrics, type TaskForCalc } from "@mes/core";
import { calendarOf } from "@/lib/calendar";
import { kstToday } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/server";

const sameTime = (a: string | null, b: string | null) => (a && b ? Date.parse(a) === Date.parse(b) : a === b);

/**
 * 계산 캐시 갱신 (PRD 10.1~10.3, D-018)
 * - 공정 실적시간·실제 시작/종료 = 그 공정 작업일보 합
 * - 금형 진척률·예상완료일·신호등
 * 사람이 입력하지 않는 값이라 서버가 서비스 키로 쓴다. 호출하는 쪽이 권한을 이미 확인한 금형만 넘긴다.
 */
export async function recalcMolds(companyId: string, moldIds: string[]): Promise<void> {
  const ids = [...new Set(moldIds.filter(Boolean))];
  if (ids.length === 0) return;
  const db = createAdminClient();
  const today = kstToday();
  const [{ data: company }, { data: molds }, { data: tasks }, { data: logs }] = await Promise.all([
    db.from("companies").select("work_start,work_end,lunch_start,lunch_end,work_days").eq("id", companyId).single(),
    db.from("molds").select("id,due_date,status").eq("company_id", companyId).in("id", ids),
    db
      .from("mold_tasks")
      .select("id,mold_id,seq,status,planned_minutes,actual_minutes,actual_start,actual_end,is_outsourced,planned_start,planned_end")
      .eq("company_id", companyId)
      .in("mold_id", ids),
    db.from("work_logs").select("mold_task_id,started_at,ended_at,work_minutes").eq("company_id", companyId).in("mold_id", ids),
  ]);
  if (!company || !molds) return;
  const cal = calendarOf(company);

  // 1) 공정 실적 캐시
  const agg = new Map<string, { minutes: number; start: string | null; end: string | null; open: boolean }>();
  for (const l of logs ?? []) {
    const a = agg.get(l.mold_task_id) ?? { minutes: 0, start: null, end: null, open: false };
    a.minutes += l.work_minutes ?? 0;
    if (!a.start || l.started_at < a.start) a.start = l.started_at;
    if (l.ended_at && (!a.end || l.ended_at > a.end)) a.end = l.ended_at;
    if (!l.ended_at) a.open = true;
    agg.set(l.mold_task_id, a);
  }
  const byMold = new Map<string, TaskForCalc[]>();
  const taskUpdates: PromiseLike<unknown>[] = [];
  for (const t of tasks ?? []) {
    const a = agg.get(t.id) ?? { minutes: 0, start: null, end: null, open: false };
    // 외주 공정은 작업일보가 없고 입고 처리 때 시작·종료가 정해진다 — 그 값을 지우지 않는다
    const keep = t.is_outsourced && a.start === null;
    const start = keep ? t.actual_start : a.start;
    const end = t.status === "done" ? (keep ? t.actual_end : a.end) : null;
    if (t.actual_minutes !== a.minutes || !sameTime(t.actual_start, start) || !sameTime(t.actual_end, end)) {
      taskUpdates.push(db.from("mold_tasks").update({ actual_minutes: a.minutes, actual_start: start, actual_end: end }).eq("id", t.id));
    }
    const list = byMold.get(t.mold_id) ?? [];
    list.push({
      seq: t.seq,
      status: t.status,
      plannedMinutes: t.planned_minutes,
      actualMinutes: a.minutes,
      isOutsourced: t.is_outsourced,
      plannedStart: t.planned_start,
      plannedEnd: t.planned_end,
    });
    byMold.set(t.mold_id, list);
  }

  // 2) 금형 캐시
  const moldUpdates = molds.map((m) => {
    if (m.status === "cancelled") {
      return db.from("molds").update({ metrics_date: today }).eq("id", m.id);
    }
    const finished = m.status === "done" || m.status === "delivered";
    const r = moldMetrics(byMold.get(m.id) ?? [], m.due_date, today, cal, finished);
    return db
      .from("molds")
      .update({ progress_pct: r.progress, expected_finish: r.expected, signal: r.signal, metrics_date: today })
      .eq("id", m.id);
  });
  await Promise.all([...taskUpdates, ...moldUpdates]);
}

/**
 * 날짜가 바뀌면 신호등(오늘 기준)이 달라진다. 목록·홈을 열 때 오늘 아직 계산 안 된 금형만 다시 계산 (D-019)
 */
export async function refreshStaleMetrics(companyId: string): Promise<void> {
  const db = createAdminClient();
  const today = kstToday();
  const { data } = await db
    .from("molds")
    .select("id")
    .eq("company_id", companyId)
    .not("status", "in", "(cancelled,delivered)")
    .or(`metrics_date.is.null,metrics_date.lt.${today}`)
    .limit(500);
  const ids = (data ?? []).map((m) => m.id as string);
  for (let i = 0; i < ids.length; i += 100) await recalcMolds(companyId, ids.slice(i, i + 100));
}

