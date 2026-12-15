/**
 * 공정 일정·진척률·신호등 계산 (PRD 10.2, 10.3, 10.6, 10.7)
 * 날짜는 모두 KST "YYYY-MM-DD" 문자열.
 */
import { addDays, addWorkdays, dailyWorkMinutes, isWorkday, type WorkCalendar } from "./calendar";

/** 계획시간이 없는 외주 공정은 480분(하루)으로 본다 (10.2) */
export const OUTSOURCED_DEFAULT_MINUTES = 480;

/** 그 날짜가 근무일이면 그대로, 아니면 바로 앞 근무일 */
export function prevWorkdayInclusive(date: string, cal: WorkCalendar): string {
  if (cal.workDays.length === 0) throw new Error("근무 요일이 하나도 없습니다");
  let d = date;
  while (!isWorkday(d, cal)) d = addDays(d, -1);
  return d;
}

/** 그 날짜가 근무일이면 그대로, 아니면 바로 다음 근무일 */
export function nextWorkdayInclusive(date: string, cal: WorkCalendar): string {
  return addWorkdays(date, 0, cal);
}

/** a → b 사이 근무일 수 (b 가 뒤면 양수: (a, b] 의 근무일 수, 앞이면 음수) */
export function workdaysBetween(a: string, b: string, cal: WorkCalendar): number {
  if (a === b) return 0;
  const sign = b > a ? 1 : -1;
  let n = 0;
  let d = a;
  for (let i = 0; i < 3700 && d !== b; i++) {
    d = addDays(d, sign);
    if (isWorkday(d, cal)) n++;
  }
  return n * sign;
}

/** 공정 기간(근무일) = max(1, 올림(분 ÷ 하루 근무분)) */
export function durationDays(minutes: number, cal: WorkCalendar): number {
  const daily = dailyWorkMinutes(cal) || 480;
  return Math.max(1, Math.ceil(Math.max(0, minutes) / daily));
}

export interface PlanStep {
  key: string;
  minutes: number;
  /** 앞 공정과의 간격(근무일, 소수는 올림) */
  gapDays: number;
}

export interface PlacedStep {
  key: string;
  start: string;
  end: string;
  days: number;
}

export interface ScheduleResult {
  steps: PlacedStep[];
  /** 역산 시작일이 오늘보다 앞이라 오늘부터 다시 배치했는가 */
  forward: boolean;
  /** 마지막 공정 종료일 */
  finish: string | null;
  /** 예상 완료가 납기보다 늦은가 */
  late: boolean;
}

/**
 * 납기 역산 배치 (10.6)
 * 1) 마지막 공정 종료일 = 납기 − 여유 근무일
 * 2) 뒤에서부터: 종료일 = 다음 공정 시작일 − 1근무일 − 간격, 시작일 = 종료일 − (기간−1)근무일
 * 3) 첫 시작일이 오늘보다 앞이면 오늘부터 앞으로 다시 배치
 */
export function backSchedule(steps: PlanStep[], due: string, today: string, cal: WorkCalendar, bufferDays = 0): ScheduleResult {
  if (steps.length === 0) return { steps: [], forward: false, finish: null, late: false };
  const gap = (s: PlanStep) => Math.max(0, Math.ceil(s.gapDays || 0));
  const placed: PlacedStep[] = new Array(steps.length);
  let end = bufferDays > 0 ? addWorkdays(due, -bufferDays, cal) : prevWorkdayInclusive(due, cal);
  for (let i = steps.length - 1; i >= 0; i--) {
    const days = durationDays(steps[i].minutes, cal);
    if (i < steps.length - 1) end = addWorkdays(placed[i + 1].start, -(1 + gap(steps[i + 1])), cal);
    const start = days > 1 ? addWorkdays(end, -(days - 1), cal) : end;
    placed[i] = { key: steps[i].key, start, end, days };
  }
  if (placed[0].start >= today) {
    const finish = placed[placed.length - 1].end;
    return { steps: placed, forward: false, finish, late: finish > due };
  }
  const fwd = forwardSchedule(steps, today, cal);
  return { steps: fwd, forward: true, finish: fwd[fwd.length - 1].end, late: fwd[fwd.length - 1].end > due };
}

/** 시작일부터 앞으로 차례대로 배치 */
export function forwardSchedule(steps: PlanStep[], from: string, cal: WorkCalendar): PlacedStep[] {
  const out: PlacedStep[] = [];
  let start = nextWorkdayInclusive(from, cal);
  steps.forEach((s, i) => {
    if (i > 0) start = addWorkdays(out[i - 1].end, 1 + Math.max(0, Math.ceil(s.gapDays || 0)), cal);
    const days = durationDays(s.minutes, cal);
    const end = days > 1 ? addWorkdays(start, days - 1, cal) : start;
    out.push({ key: s.key, start, end, days });
  });
  return out;
}

export type TaskStatus = "waiting" | "in_progress" | "paused" | "done" | "cancelled";

export interface TaskForCalc {
  seq: number;
  status: TaskStatus;
  plannedMinutes: number | null;
  actualMinutes: number;
  isOutsourced: boolean;
  plannedStart: string | null;
  plannedEnd: string | null;
}

const plannedOf = (t: TaskForCalc) =>
  t.plannedMinutes && t.plannedMinutes > 0 ? t.plannedMinutes : t.isOutsourced ? OUTSOURCED_DEFAULT_MINUTES : 0;

/** 진척률(%) (10.2). 소수 첫째 자리까지 */
export function progressPct(tasks: TaskForCalc[]): number {
  const live = tasks.filter((t) => t.status !== "cancelled");
  const total = live.reduce((s, t) => s + plannedOf(t), 0);
  if (total <= 0) {
    // 계획시간이 하나도 없으면 공정 개수로
    if (live.length === 0) return 0;
    return Math.round((live.filter((t) => t.status === "done").length / live.length) * 1000) / 10;
  }
  const done = live.reduce((s, t) => {
    const p = plannedOf(t);
    if (t.status === "done") return s + p;
    if (t.status === "in_progress" || t.status === "paused") return s + Math.min(t.actualMinutes, p);
    return s;
  }, 0);
  return Math.min(100, Math.round((done / total) * 1000) / 10);
}

/**
 * 예상 완료일 (10.2). 미완료 공정을 순서대로 보며 계획 종료일이 오늘보다 앞이면
 * "오늘 + 남은 계획시간 ÷ 하루 근무분(올림)" 근무일로 다시 잡고 뒤 공정을 같은 근무일 수만큼 민다.
 */
export function expectedFinish(tasks: TaskForCalc[], today: string, cal: WorkCalendar): string | null {
  const open = tasks
    .filter((t) => t.status !== "done" && t.status !== "cancelled" && t.plannedStart && t.plannedEnd)
    .sort((a, b) => a.seq - b.seq);
  if (open.length === 0) return null;
  const daily = dailyWorkMinutes(cal) || 480;
  let shift = 0;
  let last = "";
  for (const t of open) {
    let end = shift ? addWorkdays(t.plannedEnd!, shift, cal) : t.plannedEnd!;
    if (end < today) {
      const remaining = Math.max(plannedOf(t) - t.actualMinutes, 0);
      const newEnd = addWorkdays(today, Math.ceil(remaining / daily), cal);
      shift += workdaysBetween(end, newEnd, cal);
      end = newEnd;
    }
    if (end > last) last = end;
  }
  return last;
}

export type Signal = "green" | "yellow" | "red";

/**
 * 신호등 (10.3)
 * 빨강: 예상 완료일 > 납기, 또는 납기가 지났는데 미완료
 * 노랑: (납기까지 3근무일 이내이고 진척률 < 90%) 또는 계획 종료일이 지난 미완료 공정 1개 이상
 * 공정이 하나도 없으면 납기 지남만 빨강, 그 밖에는 null(회색)
 */
export function signalOf(input: {
  tasks: TaskForCalc[];
  due: string | null;
  today: string;
  progress: number;
  expected: string | null;
  finished: boolean;
  cal: WorkCalendar;
}): Signal | null {
  const { tasks, due, today, progress, expected, finished, cal } = input;
  if (finished) return "green";
  const live = tasks.filter((t) => t.status !== "cancelled");
  if (due && due < today) return "red";
  if (live.length === 0) return null;
  if (due && expected && expected > due) return "red";
  const overdueTask = live.some((t) => t.status !== "done" && t.plannedEnd && t.plannedEnd < today);
  if (overdueTask) return "yellow";
  if (due && workdaysBetween(today, due, cal) <= 3 && progress < 90) return "yellow";
  return "green";
}

/** 금형 한 개의 진척률·예상완료·신호등을 한 번에 */
export function moldMetrics(tasks: TaskForCalc[], due: string | null, today: string, cal: WorkCalendar, finished: boolean) {
  const progress = finished ? 100 : progressPct(tasks);
  const expected = finished ? null : expectedFinish(tasks, today, cal);
  return { progress, expected, signal: signalOf({ tasks, due, today, progress, expected, finished, cal }) };
}

/**
 * 부하표 (10.7): 공정 계획시간을 계획 기간의 근무일에 똑같이 나눠 날짜별 분으로.
 */
export function spreadMinutes(start: string, end: string, minutes: number, cal: WorkCalendar): Map<string, number> {
  const days: string[] = [];
  for (let d = start, i = 0; d <= end && i < 400; d = addDays(d, 1), i++) if (isWorkday(d, cal)) days.push(d);
  const out = new Map<string, number>();
  if (days.length === 0) {
    out.set(start, minutes);
    return out;
  }
  const per = minutes / days.length;
  for (const d of days) out.set(d, per);
  return out;
}
