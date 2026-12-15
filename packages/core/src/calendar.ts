/**
 * 근무 달력 계산 (PRD 10.1, 10.2, 10.6)
 * 한국은 서머타임이 없으므로 KST = UTC+9 고정으로 계산한다.
 */

export const KST_OFFSET_MIN = 9 * 60;

export interface WorkCalendar {
  /** "08:30" */
  workStart: string;
  /** "17:30" */
  workEnd: string;
  /** "12:00" */
  lunchStart: string;
  /** "13:00" */
  lunchEnd: string;
  /** 1=월 … 7=일 */
  workDays: number[];
}

export const DEFAULT_CALENDAR: WorkCalendar = {
  workStart: "08:30",
  workEnd: "17:30",
  lunchStart: "12:00",
  lunchEnd: "13:00",
  workDays: [1, 2, 3, 4, 5],
};

/** "HH:MM" → 자정부터 분 */
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) throw new Error(`잘못된 시각: ${hhmm}`);
  return h * 60 + m;
}

/** 하루 근무분 = 근무 종료 − 근무 시작 − 점심 */
export function dailyWorkMinutes(cal: WorkCalendar): number {
  const work = hhmmToMinutes(cal.workEnd) - hhmmToMinutes(cal.workStart);
  const lunch = Math.max(0, hhmmToMinutes(cal.lunchEnd) - hhmmToMinutes(cal.lunchStart));
  return Math.max(0, work - lunch);
}

/** "YYYY-MM-DD"(KST 날짜)의 요일 1=월 … 7=일 */
export function isoWeekday(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const js = d.getUTCDay(); // 0=일
  return js === 0 ? 7 : js;
}

export function isWorkday(dateStr: string, cal: WorkCalendar): boolean {
  return cal.workDays.includes(isoWeekday(dateStr));
}

/** 날짜 문자열에 n일(달력일) 더하기 */
export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * 근무일 기준으로 n일 이동. n>0 이면 앞으로, n<0 이면 뒤로.
 * 시작 날짜가 쉬는 날이어도 결과는 항상 근무일이다(n=0 이면 가장 가까운 다음 근무일).
 */
export function addWorkdays(dateStr: string, n: number, cal: WorkCalendar): string {
  if (cal.workDays.length === 0) throw new Error("근무 요일이 하나도 없습니다");
  const step = n < 0 ? -1 : 1;
  let cur = dateStr;
  if (n === 0) {
    while (!isWorkday(cur, cal)) cur = addDays(cur, 1);
    return cur;
  }
  let left = Math.abs(n);
  while (left > 0) {
    cur = addDays(cur, step);
    if (isWorkday(cur, cal)) left--;
  }
  return cur;
}

/** timestamptz(ISO) → KST 날짜 문자열 */
export function toKstDate(iso: string | Date): string {
  const t = typeof iso === "string" ? new Date(iso).getTime() : iso.getTime();
  return new Date(t + KST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** KST 날짜 + "HH:MM" → UTC epoch ms */
function kstDateTimeToMs(dateStr: string, minutesOfDay: number): number {
  const base = Date.parse(`${dateStr}T00:00:00Z`);
  return base + (minutesOfDay - KST_OFFSET_MIN) * 60_000;
}

/**
 * 작업시간(분) = (종료 − 시작) − 일시정지 − 점심시간과 겹친 분  (PRD 10.1)
 * 자정을 넘는 작업도 날짜마다 점심 겹침을 뺀다. 결과는 0 이상 정수.
 */
export function workMinutes(
  startedAt: string | Date,
  endedAt: string | Date,
  cal: Pick<WorkCalendar, "lunchStart" | "lunchEnd">,
  pausedMinutes = 0,
): number {
  const s = new Date(startedAt).getTime();
  const e = new Date(endedAt).getTime();
  if (!(e > s)) return 0;
  const total = (e - s) / 60_000;

  const ls = hhmmToMinutes(cal.lunchStart);
  const le = hhmmToMinutes(cal.lunchEnd);
  let lunchOverlap = 0;
  if (le > ls) {
    let day = toKstDate(new Date(s));
    const lastDay = toKstDate(new Date(e));
    // 안전장치: 최대 60일
    for (let i = 0; i < 60; i++) {
      const lunchS = kstDateTimeToMs(day, ls);
      const lunchE = kstDateTimeToMs(day, le);
      const overlap = Math.min(e, lunchE) - Math.max(s, lunchS);
      if (overlap > 0) lunchOverlap += overlap / 60_000;
      if (day === lastDay) break;
      day = addDays(day, 1);
    }
  }
  return Math.max(0, Math.round(total - lunchOverlap - pausedMinutes));
}
