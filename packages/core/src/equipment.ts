/**
 * 설비 상태·가동률 계산 (PRD F3, 10.5)
 * 시각은 모두 epoch ms. 날짜는 KST "YYYY-MM-DD".
 */
import { KST_OFFSET_MIN, addDays, dailyWorkMinutes, hhmmToMinutes, isWorkday, type WorkCalendar } from "./calendar";

export interface Interval {
  start: number;
  end: number;
}

export type EquipmentState = "running" | "idle" | "stopped" | "off";
export type StateSource = "work_log" | "api" | "manual";
export type EquipmentEventType = "RUN" | "IDLE" | "STOP" | "ALARM" | "COUNT";

/** KST 날짜의 00:00 ~ 다음날 00:00 */
export function dayRange(date: string): Interval {
  const start = Date.parse(`${date}T00:00:00Z`) - KST_OFFSET_MIN * 60_000;
  return { start, end: start + 86_400_000 };
}

/** KST 날짜 + 자정부터 분 → epoch ms */
export function kstMs(date: string, minutesOfDay: number): number {
  return dayRange(date).start + minutesOfDay * 60_000;
}

/** 겹치거나 붙은 구간을 합친다 (정렬 포함) */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

/** 구간 목록을 [a, b) 로 자른다 */
export function clipIntervals(list: Interval[], a: number, b: number): Interval[] {
  return list.map((i) => ({ start: Math.max(i.start, a), end: Math.min(i.end, b) })).filter((i) => i.end > i.start);
}

/** a 에서 b 구간들을 뺀다 */
export function subtractIntervals(a: Interval[], b: Interval[]): Interval[] {
  const cut = mergeIntervals(b);
  const out: Interval[] = [];
  for (const i of mergeIntervals(a)) {
    let cur = i.start;
    for (const c of cut) {
      if (c.end <= cur || c.start >= i.end) continue;
      if (c.start > cur) out.push({ start: cur, end: c.start });
      cur = Math.max(cur, c.end);
    }
    if (cur < i.end) out.push({ start: cur, end: i.end });
  }
  return out;
}

export function totalMinutes(list: Interval[]): number {
  return Math.round(mergeIntervals(list).reduce((s, i) => s + (i.end - i.start), 0) / 60_000);
}

export interface PauseLike {
  paused_at: string;
  resumed_at: string | null;
}

/** 작업일보 1건의 가동 구간 = 시작~종료(진행 중이면 지금) − 일시정지 */
export function logIntervals(startedAt: string, endedAt: string | null, pauses: PauseLike[], nowMs: number): Interval[] {
  const s = Date.parse(startedAt);
  const e = endedAt ? Date.parse(endedAt) : nowMs;
  if (!(e > s)) return [];
  const paused = pauses.map((p) => ({ start: Date.parse(p.paused_at), end: p.resumed_at ? Date.parse(p.resumed_at) : e }));
  return subtractIntervals([{ start: s, end: e }], paused);
}

/** 그 날의 점심시간 구간 (작업일보 가동시간에서 뺀다, PRD 10.1) */
export function lunchInterval(date: string, cal: Pick<WorkCalendar, "lunchStart" | "lunchEnd">): Interval[] {
  const ls = hhmmToMinutes(cal.lunchStart);
  const le = hhmmToMinutes(cal.lunchEnd);
  return le > ls ? [{ start: kstMs(date, ls), end: kstMs(date, le) }] : [];
}

export interface EventLike {
  event: EquipmentEventType;
  at: number;
}

/**
 * 수신 이벤트 → RUN 구간. RUN 부터 다음 IDLE/STOP/ALARM(또는 끝)까지가 가동.
 * before = 구간 시작 전 마지막 상태 이벤트(있으면) — 전날부터 돌던 설비.
 * COUNT 는 상태를 바꾸지 않는다.
 */
export function eventRunIntervals(events: EventLike[], before: EquipmentEventType | null, from: number, to: number): Interval[] {
  const out: Interval[] = [];
  let runningSince: number | null = before === "RUN" ? from : null;
  for (const ev of [...events].sort((a, b) => a.at - b.at)) {
    if (ev.event === "COUNT" || ev.at >= to) continue;
    const at = Math.max(ev.at, from);
    if (ev.event === "RUN") {
      if (runningSince === null) runningSince = at;
    } else if (runningSince !== null) {
      out.push({ start: runningSince, end: at });
      runningSince = null;
    }
  }
  if (runningSince !== null) out.push({ start: runningSince, end: to });
  return out.filter((i) => i.end > i.start);
}

/** 부하시간(분): 근무요일이면 하루 근무분, 아니면 0 (PRD 10.5) */
export function loadMinutes(date: string, cal: WorkCalendar): number {
  return isWorkday(date, cal) ? dailyWorkMinutes(cal) : 0;
}

export interface DaySources {
  /** 그 설비 작업일보들의 가동 구간 (점심 빼기 전) */
  logs: Interval[];
  /** 수신 이벤트 RUN 구간 */
  events: Interval[];
  /** 그 날 수신 이벤트가 하나라도 있었나 */
  hasEvents: boolean;
}

/**
 * 하루 가동시간(분): 그 날 수신 이벤트가 있으면 RUN 구간 합, 없으면 작업일보 작업시간 합(점심 제외).
 * 같은 설비에서 두 사람이 동시에 작업해도 겹친 시간은 한 번만 센다.
 */
export function runMinutesOnDay(date: string, src: DaySources, cal: WorkCalendar): { minutes: number; source: "api" | "work_log" } {
  const day = dayRange(date);
  if (src.hasEvents) return { minutes: totalMinutes(clipIntervals(src.events, day.start, day.end)), source: "api" };
  const work = subtractIntervals(clipIntervals(src.logs, day.start, day.end), lunchInterval(date, cal));
  return { minutes: totalMinutes(work), source: "work_log" };
}

/** 시간가동률(%) = 가동 ÷ 부하. 부하 0(쉬는 날)이면 null. 잔업으로 100 을 넘을 수 있다 */
export function utilizationPct(run: number, load: number): number | null {
  if (load <= 0) return null;
  return Math.round((run / load) * 1000) / 10;
}

export interface StateInput {
  /** 지금 열려 있는 비가동 기록 */
  openDowntime: boolean;
  /** 이 설비에서 진행 중인 작업일보들 (일시정지 여부) */
  openLogs: { paused: boolean }[];
  /** 수신 API 로 받은 마지막 상태와 시각 */
  api: { event: EquipmentEventType; at: number } | null;
  nowMs: number;
  cal: WorkCalendar;
}

/**
 * 수신 API 신호는 이 시간 안에 받은 것만 지금 상태로 믿는다.
 * 수집기는 상태가 바뀔 때만 보내므로 길게 잡고, 수집기가 멈춘 채 하루가 지나면 작업일보 기준으로 돌아간다.
 */
export const API_FRESH_MS = 12 * 3_600_000;

/**
 * 지금 설비 상태 (S50)
 * 1) 비가동 등록이 열려 있으면 정지(사람이 직접 알린 것이 가장 확실)
 * 2) 12시간 안에 받은 수신 API 상태가 있으면 그것 (자동수집 우선, PRD 10.5)
 * 3) 진행 중 작업일보가 있으면 가동 (모두 일시정지면 대기)
 * 4) 근무시간이면 대기, 아니면 꺼짐
 */
export function equipmentState(input: StateInput): { state: EquipmentState; source: StateSource | null } {
  if (input.openDowntime) return { state: "stopped", source: "manual" };
  if (input.api && input.nowMs - input.api.at <= API_FRESH_MS && input.api.event !== "COUNT") {
    const state: EquipmentState = input.api.event === "RUN" ? "running" : input.api.event === "IDLE" ? "idle" : "stopped";
    return { state, source: "api" };
  }
  if (input.openLogs.length > 0) {
    return { state: input.openLogs.some((l) => !l.paused) ? "running" : "idle", source: "work_log" };
  }
  return { state: inWorkHours(input.nowMs, input.cal) ? "idle" : "off", source: null };
}

/** 지금이 근무일의 근무시간 안인가 */
export function inWorkHours(nowMs: number, cal: WorkCalendar): boolean {
  const kst = new Date(nowMs + KST_OFFSET_MIN * 60_000);
  const date = kst.toISOString().slice(0, 10);
  if (!isWorkday(date, cal)) return false;
  const m = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return m >= hhmmToMinutes(cal.workStart) && m < hhmmToMinutes(cal.workEnd);
}

export interface TimelineSeg {
  kind: "run" | "stop";
  start: number;
  end: number;
}

/**
 * 하루 타임라인 막대(S51): 가동(초록)·비가동(빨강). 나머지는 대기.
 * 비가동 등록과 겹친 가동은 비가동으로 보인다.
 */
export function dayTimeline(run: Interval[], stops: Interval[], from: number, to: number): TimelineSeg[] {
  const s = mergeIntervals(clipIntervals(stops, from, to));
  const r = subtractIntervals(clipIntervals(run, from, to), s);
  return [...r.map((i) => ({ kind: "run" as const, ...i })), ...s.map((i) => ({ kind: "stop" as const, ...i }))].sort((a, b) => a.start - b.start);
}

/** 타임라인 축: 근무 시작 1시간 전 ~ 근무 끝 1시간 뒤. 그 밖의 기록이 있으면 넓힌다(0~24시 안에서) */
export function timelineAxis(date: string, cal: WorkCalendar, segs: Interval[]): Interval {
  const day = dayRange(date);
  let start = kstMs(date, Math.max(0, hhmmToMinutes(cal.workStart) - 60));
  let end = kstMs(date, Math.min(24 * 60, hhmmToMinutes(cal.workEnd) + 60));
  for (const s of segs) {
    start = Math.min(start, Math.max(s.start, day.start));
    end = Math.max(end, Math.min(s.end, day.end));
  }
  // 정시로 맞춘다
  const hour = 3_600_000;
  start = day.start + Math.floor((start - day.start) / hour) * hour;
  end = day.start + Math.ceil((end - day.start) / hour) * hour;
  return { start, end };
}

/** 비가동 사유별 합계(분), 많은 순 */
export function downtimeRanking(items: { reason: string; start: number; end: number }[], from: number, to: number): { reason: string; minutes: number }[] {
  const by = new Map<string, Interval[]>();
  for (const i of items) {
    const list = by.get(i.reason) ?? [];
    list.push({ start: i.start, end: i.end });
    by.set(i.reason, list);
  }
  return [...by.entries()]
    .map(([reason, list]) => ({ reason, minutes: totalMinutes(clipIntervals(list, from, to)) }))
    .filter((r) => r.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}

export type RatePeriod = "day" | "week" | "month";

export interface RateBucket {
  /** 표시용 첫 날짜 */
  from: string;
  to: string;
  run: number;
  load: number;
  pct: number | null;
}

/**
 * 기간별 가동률 막대 (S51 일/주/월). perDay = 날짜별 가동분.
 * day: 최근 14일, week: 최근 8주(월요일 시작), month: 최근 6개월.
 */
export function rateBuckets(period: RatePeriod, today: string, perDay: Map<string, number>, cal: WorkCalendar): RateBucket[] {
  const ranges: [string, string][] = [];
  if (period === "day") {
    for (let i = 13; i >= 0; i--) {
      const d = addDays(today, -i);
      ranges.push([d, d]);
    }
  } else if (period === "week") {
    const wd = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
    const monday = addDays(today, 1 - wd);
    for (let i = 7; i >= 0; i--) {
      const s = addDays(monday, -7 * i);
      ranges.push([s, i === 0 ? today : addDays(s, 6)]);
    }
  } else {
    const [y, m] = today.split("-").map(Number);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      const s = d.toISOString().slice(0, 10);
      const e = i === 0 ? today : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      ranges.push([s, e]);
    }
  }
  return ranges.map(([from, to]) => {
    let run = 0;
    let load = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      run += perDay.get(d) ?? 0;
      load += loadMinutes(d, cal);
    }
    return { from, to, run, load, pct: utilizationPct(run, load) };
  });
}

/** 공정 단계 → 금형 상태 (작업을 시작하면 금형 상태가 그 단계로 바뀐다, D-024) */
export function moldStatusForStage(stage: string): string | null {
  const map: Record<string, string> = {
    design: "design",
    machining: "machining",
    heat_treat: "heat_treat",
    assembly: "assembly",
    tryout: "tryout",
    rework: "rework",
  };
  return map[stage] ?? null;
}
