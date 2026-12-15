/**
 * 작업일보 이상 표시(F2-5)와 부하표(10.7), 공정계획 막대 옮기기 계산
 */
import { addDays, addWorkdays, dailyWorkMinutes, hhmmToMinutes, isWorkday, toKstDate, type WorkCalendar } from "./calendar";
import { nextWorkdayInclusive, spreadMinutes, workdaysBetween } from "./schedule";

export type Anomaly = "missing_end" | "over_12h" | "overlap" | "time_edited";

export interface LogForCheck {
  id: string;
  workerId: string;
  startedAt: string;
  endedAt: string | null;
  timeEdited?: boolean;
}

const KST_MS = 9 * 3600_000;
const HOUR = 3600_000;

/** 그 KST 날짜의 HH:MM 시각 (ms) */
function kstMs(date: string, hhmm: string): number {
  return Date.parse(`${date}T00:00:00Z`) + hhmmToMinutes(hhmm) * 60_000 - KST_MS;
}

/**
 * 이상 배지 (PRD S43, F2-5)
 * - 종료 누락: 아직 안 끝났는데 시작한 날의 근무 종료 + 30분이 지났다
 * - 12시간 초과: 종료(없으면 지금) − 시작 > 12시간
 * - 시간 겹침: 같은 작업자의 두 기록이 시간상 겹친다 (진행 중이면 지금까지로 본다)
 * - 시각 수정됨: 현장에서 시각을 고쳐 저장했다
 */
export function logAnomalies(logs: LogForCheck[], nowMs: number, cal: Pick<WorkCalendar, "workEnd">): Map<string, Anomaly[]> {
  const out = new Map<string, Anomaly[]>();
  const add = (id: string, a: Anomaly) => {
    const list = out.get(id) ?? [];
    if (!list.includes(a)) list.push(a);
    out.set(id, list);
  };
  const span = (l: LogForCheck): [number, number] => {
    const s = Date.parse(l.startedAt);
    return [s, l.endedAt ? Date.parse(l.endedAt) : Math.max(s, nowMs)];
  };

  for (const l of logs) {
    const [s, e] = span(l);
    if (!l.endedAt && nowMs > kstMs(toKstDate(l.startedAt), cal.workEnd) + 30 * 60_000) add(l.id, "missing_end");
    if (e - s > 12 * HOUR) add(l.id, "over_12h");
    if (l.timeEdited) add(l.id, "time_edited");
  }

  // 종료 누락 기록은 끝 시각을 모르니 겹침 계산에서 뺀다 (모든 기록과 겹쳐 보이게 되므로)
  const byWorker = new Map<string, LogForCheck[]>();
  for (const l of logs.filter((x) => !out.get(x.id)?.includes("missing_end"))) byWorker.set(l.workerId, [...(byWorker.get(l.workerId) ?? []), l]);
  for (const list of byWorker.values()) {
    const sorted = [...list].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    let maxEnd = -Infinity;
    let maxId: string | null = null;
    for (const l of sorted) {
      const [s, e] = span(l);
      if (maxId && s < maxEnd) {
        add(l.id, "overlap");
        add(maxId, "overlap");
      }
      if (e > maxEnd) {
        maxEnd = e;
        maxId = l.id;
      }
    }
  }
  return out;
}

/* ───────── 부하표 (10.7) ───────── */

export interface LoadItem {
  equipmentId: string;
  start: string;
  end: string;
  minutes: number;
}

export type LoadLevel = "none" | "ok" | "warn" | "over";

/** 80% 이상 노랑, 100% 초과 빨강 */
export function loadLevel(pct: number): LoadLevel {
  if (pct <= 0) return "none";
  if (pct > 100) return "over";
  if (pct >= 80) return "warn";
  return "ok";
}

/** 기간 안의 근무일 목록 */
export function workdaysIn(from: string, to: string, cal: WorkCalendar): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) if (isWorkday(d, cal)) out.push(d);
  return out;
}

/**
 * 설비 × 날짜 부하(%) = 그날 나눠 놓은 계획분 ÷ 하루 근무분 × 100 (정수 반올림)
 * 돌려주는 값: 설비id → (날짜 → {minutes, pct})
 */
export function loadTable(items: LoadItem[], from: string, to: string, cal: WorkCalendar): Map<string, Map<string, { minutes: number; pct: number }>> {
  const daily = dailyWorkMinutes(cal) || 480;
  const out = new Map<string, Map<string, { minutes: number; pct: number }>>();
  for (const it of items) {
    if (it.end < from || it.start > to || !(it.minutes > 0)) continue;
    const per = spreadMinutes(it.start, it.end, it.minutes, cal);
    for (const [day, m] of per) {
      if (day < from || day > to) continue;
      const row = out.get(it.equipmentId) ?? new Map();
      const cell = row.get(day) ?? { minutes: 0, pct: 0 };
      cell.minutes += m;
      cell.pct = Math.round((cell.minutes / daily) * 100);
      row.set(day, cell);
      out.set(it.equipmentId, row);
    }
  }
  return out;
}

/* ───────── 공정계획 막대 옮기기 (S32) ───────── */

export interface PlanBar {
  id: string;
  seq: number;
  start: string;
  end: string;
  /** 끝났거나 취소된 공정은 옮기지 않는다 */
  locked?: boolean;
}

/** 막대를 근무일 n일 옮긴다. 기간(근무일 수)은 그대로 */
export function shiftBar(start: string, end: string, n: number, cal: WorkCalendar): { start: string; end: string } {
  const s0 = nextWorkdayInclusive(start, cal);
  const len = Math.max(0, workdaysBetween(s0, end < s0 ? s0 : end, cal));
  const s = addWorkdays(s0, n, cal);
  return { start: s, end: addWorkdays(s, len, cal) };
}

/**
 * 같은 금형에서 바뀐 공정 뒤의 공정들이 앞 공정 끝과 겹치면, 앞 공정 끝 다음 근무일로 밀어낸다.
 * bars 는 그 금형의 공정 전체(바뀐 값 반영). 밀린 막대만 돌려준다.
 */
export function pushFollowing(bars: PlanBar[], changedId: string, cal: WorkCalendar): PlanBar[] {
  const sorted = [...bars].sort((a, b) => a.seq - b.seq);
  const idx = sorted.findIndex((b) => b.id === changedId);
  if (idx < 0) return [];
  const moved: PlanBar[] = [];
  let prevEnd = sorted[idx].end;
  for (let i = idx + 1; i < sorted.length; i++) {
    const b = sorted[i];
    if (b.locked) continue;
    if (b.start <= prevEnd) {
      const len = Math.max(0, workdaysBetween(nextWorkdayInclusive(b.start, cal), b.end, cal));
      const start = addWorkdays(prevEnd, 1, cal);
      const nb = { ...b, start, end: addWorkdays(start, len, cal) };
      moved.push(nb);
      prevEnd = nb.end;
    } else {
      prevEnd = b.end > prevEnd ? b.end : prevEnd;
    }
  }
  return moved;
}

/** 바뀐 공정 뒤에 겹치는 공정이 몇 개인지 ("뒤 공정 n개도 같이 미룰까요?") */
export function overlapCount(bars: PlanBar[], changedId: string, cal: WorkCalendar): number {
  return pushFollowing(bars, changedId, cal).length;
}
