import "server-only";
import {
  addDays,
  dayRange,
  dayTimeline,
  downtimeRanking,
  equipmentState,
  eventRunIntervals,
  loadMinutes,
  logIntervals,
  rateBuckets,
  runMinutesOnDay,
  timelineAxis,
  toKstDate,
  utilizationPct,
  type EquipmentEventType,
  type EquipmentState,
  type Interval,
  type PauseLike,
  type RateBucket,
  type RatePeriod,
  type StateSource,
  type TimelineSeg,
  type WorkCalendar,
} from "@mes/core";
import { createAdminClient } from "@/lib/supabase/server";
import type { EquipmentType, WorkResult } from "@/lib/types";

/*
 * 설비 화면(S50·S51) 데이터.
 * 작업자도 설비 현황을 보므로(다른 사람 작업 포함) 서버가 서비스 키로 읽는다. 모든 쿼리에 company_id 필수 (D-023).
 * 화면을 여는 쪽(page)이 requireMember 로 소속을 먼저 확인한다.
 */

type Db = ReturnType<typeof createAdminClient>;

interface EqRow {
  id: string;
  code: string;
  name: string;
  type: EquipmentType;
  maker: string | null;
  model: string | null;
  installed_on: string | null;
  status: EquipmentState;
  status_changed_at: string | null;
  status_source: StateSource | null;
  active: boolean;
}

interface LogRow {
  id: string;
  equipment_id: string;
  worker_id: string;
  mold_id: string;
  mold_task_id: string;
  started_at: string;
  ended_at: string | null;
  work_minutes: number | null;
  result: WorkResult | null;
}

interface DowntimeRow {
  id: string;
  equipment_id: string;
  reason_id: string;
  started_at: string;
  ended_at: string | null;
  note: string | null;
}

const EQ_COLS = "id,code,name,type,maker,model,installed_on,status,status_changed_at,status_source,active";
const LOG_COLS = "id,equipment_id,worker_id,mold_id,mold_task_id,started_at,ended_at,work_minutes,result";
const iso = (ms: number) => new Date(ms).toISOString();

/** 수신 API 로 받은 마지막 상태 (설비 행에 저장됨) */
function apiStatusOf(e: EqRow): { event: EquipmentEventType; at: number } | null {
  if (e.status_source !== "api" || !e.status_changed_at) return null;
  const event: EquipmentEventType = e.status === "running" ? "RUN" : e.status === "stopped" ? "STOP" : "IDLE";
  return { event, at: Date.parse(e.status_changed_at) };
}

/** 기간 [from, to) 에 걸친 작업일보 (설비가 정해진 것만) + 일시정지 */
async function logsTouching(db: Db, companyId: string, from: number, to: number, equipmentId?: string) {
  let q = db
    .from("work_logs")
    .select(LOG_COLS)
    .eq("company_id", companyId)
    .not("equipment_id", "is", null)
    .lt("started_at", iso(to))
    .or(`ended_at.is.null,ended_at.gte.${iso(from)}`)
    .order("started_at")
    .limit(5000);
  if (equipmentId) q = q.eq("equipment_id", equipmentId);
  const { data } = await q;
  const logs = (data ?? []) as LogRow[];
  const pauses = new Map<string, PauseLike[]>();
  for (let i = 0; i < logs.length; i += 200) {
    const ids = logs.slice(i, i + 200).map((l) => l.id);
    const { data: ps } = await db.from("work_log_pauses").select("work_log_id,paused_at,resumed_at").eq("company_id", companyId).in("work_log_id", ids);
    for (const p of ps ?? []) {
      const list = pauses.get(p.work_log_id as string) ?? [];
      list.push({ paused_at: p.paused_at as string, resumed_at: p.resumed_at as string | null });
      pauses.set(p.work_log_id as string, list);
    }
  }
  return { logs, pauses };
}

/** 기간 [from, to) 에 걸친 비가동 기록 */
async function downtimesTouching(db: Db, companyId: string, from: number, to: number, equipmentId?: string) {
  let q = db
    .from("downtime_events")
    .select("id,equipment_id,reason_id,started_at,ended_at,note")
    .eq("company_id", companyId)
    .lt("started_at", iso(to))
    .or(`ended_at.is.null,ended_at.gte.${iso(from)}`)
    .order("started_at")
    .limit(5000);
  if (equipmentId) q = q.eq("equipment_id", equipmentId);
  const { data } = await q;
  return (data ?? []) as DowntimeRow[];
}

/** 기간 [from, to) 의 수신 이벤트 (상태 이벤트만) */
async function eventsIn(db: Db, companyId: string, from: number, to: number, equipmentId?: string) {
  let q = db
    .from("equipment_events")
    .select("equipment_id,event,occurred_at")
    .eq("company_id", companyId)
    .in("event", ["RUN", "IDLE", "STOP", "ALARM"])
    .gte("occurred_at", iso(from))
    .lt("occurred_at", iso(to))
    .order("occurred_at")
    .limit(20000);
  if (equipmentId) q = q.eq("equipment_id", equipmentId);
  const { data, error } = await q;
  if (error) return []; // 표가 아직 없는 DB(M3 SQL 실행 전)에서도 화면은 뜨게
  return (data ?? []).map((e) => ({ equipmentId: e.equipment_id as string, event: e.event as EquipmentEventType, at: Date.parse(e.occurred_at as string) }));
}

async function namesOf(db: Db, companyId: string, logs: LogRow[]) {
  const uniq = (xs: string[]) => [...new Set(xs)];
  const [{ data: workers }, { data: molds }, { data: tasks }] = await Promise.all([
    db.from("workers").select("id,name").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.worker_id))),
    db.from("molds").select("id,mold_no,name").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.mold_id))),
    db.from("mold_tasks").select("id,process:processes(name)").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.mold_task_id))),
  ]);
  return {
    worker: new Map((workers ?? []).map((w) => [w.id as string, w.name as string])),
    mold: new Map((molds ?? []).map((m) => [m.id as string, { no: m.mold_no as string, name: m.name as string }])),
    process: new Map((tasks ?? []).map((t) => [t.id as string, ((t.process as unknown as { name: string } | null)?.name ?? "") as string])),
  };
}

async function reasonNames(db: Db, companyId: string) {
  const { data } = await db.from("downtime_reasons").select("id,name").eq("company_id", companyId);
  return new Map((data ?? []).map((r) => [r.id as string, r.name as string]));
}

/** 작업일보 → 설비별 가동 구간 */
function intervalsByEquipment(logs: LogRow[], pauses: Map<string, PauseLike[]>, nowMs: number) {
  const by = new Map<string, Interval[]>();
  for (const l of logs) {
    const list = by.get(l.equipment_id) ?? [];
    list.push(...logIntervals(l.started_at, l.ended_at, pauses.get(l.id) ?? [], nowMs));
    by.set(l.equipment_id, list);
  }
  return by;
}

/* ═════════════ S50 설비 현황 ═════════════ */

export interface CurrentJob {
  logId: string;
  workerName: string;
  moldId: string;
  moldNo: string;
  processName: string;
  startedAt: string;
  paused: boolean;
}

export interface BoardCard {
  id: string;
  code: string;
  name: string;
  type: EquipmentType;
  state: EquipmentState;
  source: StateSource | null;
  stopReason: string | null;
  stopSince: string | null;
  /** 정지 상태가 시작된 때 (수동 비가동 또는 설비 신호) */
  stoppedSince: string | null;
  jobs: CurrentJob[];
  runMinutes: number;
  utilization: number | null;
  runSource: "api" | "work_log";
}

export interface Board {
  cards: BoardCard[];
  running: number;
  total: number;
  /** 오늘 평균 가동률 = Σ가동 ÷ Σ부하 */
  avgUtilization: number | null;
}

export async function getEquipmentBoard(companyId: string, cal: WorkCalendar, nowMs = Date.now()): Promise<Board> {
  const db = createAdminClient();
  const today = toKstDate(new Date(nowMs));
  const day = dayRange(today);
  const { data: eqs } = await db.from("equipment").select(EQ_COLS).eq("company_id", companyId).eq("active", true).order("sort").order("code");
  const equipment = (eqs ?? []) as EqRow[];

  const [{ logs, pauses }, downtimes, events, reasons] = await Promise.all([
    logsTouching(db, companyId, day.start, day.end),
    downtimesTouching(db, companyId, day.start, day.end),
    eventsIn(db, companyId, day.start, day.end),
    reasonNames(db, companyId),
  ]);
  const openLogs = logs.filter((l) => !l.ended_at);
  const names = await namesOf(db, companyId, openLogs);
  const logRuns = intervalsByEquipment(logs, pauses, nowMs);
  const load = loadMinutes(today, cal);

  let runSum = 0;
  let loadSum = 0;
  const cards = equipment.map((e): BoardCard => {
    const open = openLogs.filter((l) => l.equipment_id === e.id);
    const jobs = open.map((l) => ({
      logId: l.id,
      workerName: names.worker.get(l.worker_id) ?? "",
      moldId: l.mold_id,
      moldNo: names.mold.get(l.mold_id)?.no ?? "",
      processName: names.process.get(l.mold_task_id) ?? "",
      startedAt: l.started_at,
      paused: (pauses.get(l.id) ?? []).some((p) => !p.resumed_at),
    }));
    const stop = downtimes.find((d) => d.equipment_id === e.id && !d.ended_at) ?? null;
    const api = apiStatusOf(e);
    const st = equipmentState({ openDowntime: !!stop, openLogs: jobs.map((j) => ({ paused: j.paused })), api, nowMs, cal });
    const evs = events.filter((x) => x.equipmentId === e.id);
    const before = api && api.at < day.start ? api.event : null;
    const run = runMinutesOnDay(
      today,
      { logs: logRuns.get(e.id) ?? [], events: eventRunIntervals(evs, before, day.start, Math.min(nowMs, day.end)), hasEvents: evs.length > 0 || before === "RUN" },
      cal,
    );
    runSum += run.minutes;
    loadSum += load;
    return {
      id: e.id,
      code: e.code,
      name: e.name,
      type: e.type,
      state: st.state,
      source: st.source,
      stopReason: stop ? (reasons.get(stop.reason_id) ?? null) : null,
      stopSince: stop?.started_at ?? null,
      stoppedSince: st.state !== "stopped" ? null : (stop?.started_at ?? (st.source === "api" ? e.status_changed_at : null)),
      jobs,
      runMinutes: run.minutes,
      utilization: utilizationPct(run.minutes, load),
      runSource: run.source,
    };
  });
  return {
    cards,
    running: cards.filter((c) => c.state === "running").length,
    total: cards.length,
    avgUtilization: utilizationPct(runSum, loadSum),
  };
}

/* ═════════════ S51 설비 상세 ═════════════ */

export interface RecentLog {
  id: string;
  workerName: string;
  moldId: string;
  moldNo: string;
  processName: string;
  startedAt: string;
  endedAt: string | null;
  workMinutes: number | null;
  result: WorkResult | null;
}

export interface EquipmentDetail {
  equipment: EqRow;
  rate: number | null;
  state: EquipmentState;
  source: StateSource | null;
  openDowntime: { id: string; reason: string; since: string; note: string | null } | null;
  jobs: CurrentJob[];
  today: string;
  axis: Interval;
  timeline: TimelineSeg[];
  todayRun: number;
  todayLoad: number;
  todayRunSource: "api" | "work_log";
  buckets: RateBucket[];
  ranking: { reason: string; minutes: number }[];
  recent: RecentLog[];
  lastEvents: { event: EquipmentEventType; value: string | null; program: string | null; occurredAt: string; receivedAt: string }[];
}

/** 기간 막대 계산에 필요한 처음 날짜 */
function periodStart(period: RatePeriod, today: string): string {
  if (period === "day") return addDays(today, -13);
  if (period === "week") return addDays(today, -7 * 8 - 7);
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - 5, 1)).toISOString().slice(0, 10);
}

export async function getEquipmentDetail(
  companyId: string,
  id: string,
  cal: WorkCalendar,
  period: RatePeriod,
  rate: number | null,
  nowMs = Date.now(),
): Promise<EquipmentDetail | null> {
  const db = createAdminClient();
  const { data: e } = await db.from("equipment").select(EQ_COLS).eq("company_id", companyId).eq("id", id).maybeSingle();
  if (!e) return null;
  const eq = e as EqRow;
  const today = toKstDate(new Date(nowMs));
  const first = periodStart(period, today);
  const from = dayRange(first).start;
  const to = dayRange(today).end;
  const end = Math.min(nowMs, to);

  const [{ logs, pauses }, downtimes, events, reasons, { data: recentRows }, lastEventsRes] = await Promise.all([
    logsTouching(db, companyId, from, to, id),
    downtimesTouching(db, companyId, from, to, id),
    eventsIn(db, companyId, from, to, id),
    reasonNames(db, companyId),
    db.from("work_logs").select(LOG_COLS).eq("company_id", companyId).eq("equipment_id", id).order("started_at", { ascending: false }).limit(20),
    db.from("equipment_events").select("event,value,program,occurred_at,received_at").eq("company_id", companyId).eq("equipment_id", id).order("received_at", { ascending: false }).limit(10),
  ]);
  const recentLogs = (recentRows ?? []) as LogRow[];
  const openLogs = logs.filter((l) => !l.ended_at);
  const names = await namesOf(db, companyId, [...recentLogs, ...openLogs]);

  // 지금 상태
  const jobs = openLogs.map((l) => ({
    logId: l.id,
    workerName: names.worker.get(l.worker_id) ?? "",
    moldId: l.mold_id,
    moldNo: names.mold.get(l.mold_id)?.no ?? "",
    processName: names.process.get(l.mold_task_id) ?? "",
    startedAt: l.started_at,
    paused: (pauses.get(l.id) ?? []).some((p) => !p.resumed_at),
  }));
  const stop = downtimes.find((d) => !d.ended_at) ?? null;
  const api = apiStatusOf(eq);
  const st = equipmentState({ openDowntime: !!stop, openLogs: jobs, api, nowMs, cal });

  // 날짜별 가동시간
  const logRun = intervalsByEquipment(logs, pauses, nowMs).get(id) ?? [];
  const evRun = eventRunIntervals(events, null, from, end);
  const eventDays = new Set(events.map((x) => toKstDate(new Date(x.at))));
  const perDay = new Map<string, number>();
  let todayRun = { minutes: 0, source: "work_log" as "api" | "work_log" };
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const r = runMinutesOnDay(d, { logs: logRun, events: evRun, hasEvents: eventDays.has(d) }, cal);
    perDay.set(d, r.minutes);
    if (d === today) todayRun = r;
  }

  // 오늘 타임라인: 이벤트가 있으면 이벤트 RUN, 없으면 작업일보
  const day = dayRange(today);
  const runToday = eventDays.has(today) ? evRun : logRun;
  const stopsToday = downtimes.map((d) => ({ start: Date.parse(d.started_at), end: d.ended_at ? Date.parse(d.ended_at) : end }));
  const segs = dayTimeline(runToday, stopsToday, day.start, end);
  const axis = timelineAxis(today, cal, segs);

  // 비가동 사유 순위 (보고 있는 기간)
  const buckets = rateBuckets(period, today, perDay, cal);
  const rankFrom = dayRange(buckets[0]?.from ?? today).start;
  const ranking = downtimeRanking(
    downtimes.map((d) => ({ reason: reasons.get(d.reason_id) ?? "", start: Date.parse(d.started_at), end: d.ended_at ? Date.parse(d.ended_at) : end })),
    rankFrom,
    end,
  );

  return {
    equipment: eq,
    rate,
    state: st.state,
    source: st.source,
    openDowntime: stop ? { id: stop.id, reason: reasons.get(stop.reason_id) ?? "", since: stop.started_at, note: stop.note } : null,
    jobs,
    today,
    axis,
    timeline: segs,
    todayRun: todayRun.minutes,
    todayLoad: loadMinutes(today, cal),
    todayRunSource: todayRun.source,
    buckets,
    ranking,
    recent: recentLogs.map((l) => ({
      id: l.id,
      workerName: names.worker.get(l.worker_id) ?? "",
      moldId: l.mold_id,
      moldNo: names.mold.get(l.mold_id)?.no ?? "",
      processName: names.process.get(l.mold_task_id) ?? "",
      startedAt: l.started_at,
      endedAt: l.ended_at,
      workMinutes: l.work_minutes,
      result: l.result,
    })),
    lastEvents: lastEventsRes.error
      ? []
      : (lastEventsRes.data ?? []).map((x) => ({
          event: x.event as EquipmentEventType,
          value: x.value as string | null,
          program: x.program as string | null,
          occurredAt: x.occurred_at as string,
          receivedAt: x.received_at as string,
        })),
  };
}

export async function getDowntimeReasons(companyId: string) {
  const { data } = await createAdminClient().from("downtime_reasons").select("id,name").eq("company_id", companyId).eq("active", true).order("sort");
  return (data ?? []) as { id: string; name: string }[];
}

/* ═════════════ S90 경영자 리포트: 기간 가동률 ═════════════ */

export interface UtilizationRow {
  id: string;
  code: string;
  name: string;
  run: number;
  load: number;
  pct: number | null;
}

/**
 * 기간 [from, to] (서울 날짜, 끝 포함) 설비별 시간가동률 (PRD 10.5). 오늘 이후 날짜는 빼고 센다.
 * 회사 평균은 Σ가동 ÷ Σ부하 (설비마다 근무일이 같으므로 단순 평균과 거의 같다).
 */
export async function getUtilization(companyId: string, cal: WorkCalendar, from: string, to: string, nowMs = Date.now()): Promise<{ rows: UtilizationRow[]; avg: number | null }> {
  const today = toKstDate(new Date(nowMs));
  const last = to < today ? to : today;
  if (last < from) return { rows: [], avg: null };
  const db = createAdminClient();
  const a = dayRange(from).start;
  const b = dayRange(last).end;
  const end = Math.min(nowMs, b);
  const [{ data: eqs }, { logs, pauses }, events] = await Promise.all([
    db.from("equipment").select("id,code,name").eq("company_id", companyId).eq("active", true).order("code"),
    logsTouching(db, companyId, a, b),
    eventsIn(db, companyId, a, b),
  ]);
  const logRunBy = intervalsByEquipment(logs, pauses, nowMs);
  const rows: UtilizationRow[] = [];
  for (const e of (eqs ?? []) as { id: string; code: string; name: string }[]) {
    const evs = events.filter((x) => x.equipmentId === e.id);
    const evRun = eventRunIntervals(evs, null, a, end);
    const eventDays = new Set(evs.map((x) => toKstDate(new Date(x.at))));
    const logRun = logRunBy.get(e.id) ?? [];
    let run = 0;
    let load = 0;
    for (let d = from; d <= last; d = addDays(d, 1)) {
      run += runMinutesOnDay(d, { logs: logRun, events: evRun, hasEvents: eventDays.has(d) }, cal).minutes;
      load += loadMinutes(d, cal);
    }
    rows.push({ id: e.id, code: e.code, name: e.name, run, load, pct: utilizationPct(run, load) });
  }
  const runSum = rows.reduce((s, r) => s + r.run, 0);
  const loadSum = rows.reduce((s, r) => s + r.load, 0);
  return { rows, avg: utilizationPct(runSum, loadSum) };
}
