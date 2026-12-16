/**
 * 경영자 리포트(S90) 계산 (PRD F9, 10.8). 기간·비교·납기준수율·평균 원가율·손익 순위·변경 추이.
 * 날짜는 모두 서울 날짜 "YYYY-MM-DD", 기간은 시작·끝 포함.
 */
import { addDays } from "./calendar";

export const REPORT_PERIODS = ["month", "last_month", "quarter", "year", "custom"] as const;
export type ReportPeriodKind = (typeof REPORT_PERIODS)[number];

export interface Period {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
/** 그 달의 마지막 날 */
const monthEnd = (y: number, m: number) => ymd(y, m + 1, 0);
const parts = (d: string) => [+d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)] as const;

/** 이번 달 / 지난달 / 이번 분기 / 올해 / 직접 선택 */
export function reportPeriod(kind: ReportPeriodKind, today: string, from?: string, to?: string): Period {
  const [y, m] = parts(today);
  switch (kind) {
    case "last_month":
      return { from: ymd(y, m - 1, 1), to: monthEnd(y, m - 1) };
    case "quarter": {
      const q = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: ymd(y, q, 1), to: monthEnd(y, q + 2) };
    }
    case "year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case "custom":
      if (from && to && from <= to) return { from, to };
      if (from && to) return { from: to, to: from };
      return reportPeriod("month", today);
    default:
      return { from: ymd(y, m, 1), to: monthEnd(y, m) };
  }
}

/** 바로 앞 같은 길이 기간 — 달·분기·해는 앞 달·앞 분기·앞 해 (전월 대비) */
export function previousPeriod(kind: ReportPeriodKind, p: Period): Period {
  const [y, m] = parts(p.from);
  if (kind === "month" || kind === "last_month") return { from: ymd(y, m - 1, 1), to: monthEnd(y, m - 1) };
  if (kind === "quarter") return { from: ymd(y, m - 3, 1), to: monthEnd(y, m - 1) };
  if (kind === "year") return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  const days = daysIn(p);
  return { from: addDays(p.from, -days), to: addDays(p.from, -1) };
}

/** 1년 전 같은 기간 (전년 대비). 2월 29일은 28일로 */
export function yearAgo(p: Period): Period {
  const shift = (d: string, end: boolean) => {
    const [y, m, dd] = parts(d);
    const last = +monthEnd(y - 1, m).slice(8);
    // 달 끝이면 1년 전에도 달 끝으로 (2/29 → 2/28)
    const isEnd = dd === +monthEnd(y, m).slice(8);
    return ymd(y - 1, m, end && isEnd ? last : Math.min(dd, last));
  };
  return { from: shift(p.from, false), to: shift(p.to, true) };
}

export function daysIn(p: Period): number {
  return Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1;
}

export const inPeriod = (date: string | null | undefined, p: Period) => !!date && date >= p.from && date <= p.to;

/** 증감률(비율). 이전 값이 0 이거나 없으면 null (비교 불가) */
export function changeRate(cur: number | null, prev: number | null): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

/** 기간 안의 금액 합 */
export function sumInPeriod(items: { date: string; amount: number }[], p: Period): number {
  return items.reduce((s, x) => (inPeriod(x.date, p) ? s + x.amount : s), 0);
}

/** 월별 합 (months: "YYYY-MM" 목록) */
export function sumByMonth(items: { date: string; amount: number }[], months: string[]): number[] {
  const idx = new Map(months.map((m, i) => [m, i]));
  const out = months.map(() => 0);
  for (const x of items) {
    const i = idx.get(x.date.slice(0, 7));
    if (i !== undefined) out[i] += x.amount;
  }
  return out;
}

/** 납기준수율 = 기간 안에 납품한 금형 중 납품일 ≤ 납기 비율 (PRD 10.8). 납품 0건이면 null */
export function deliveryRate(molds: { due: string | null; delivered: string | null }[], p: Period): { rate: number | null; onTime: number; total: number } {
  const done = molds.filter((m) => inPeriod(m.delivered, p));
  const onTime = done.filter((m) => m.due && m.delivered! <= m.due).length;
  return { rate: done.length > 0 ? onTime / done.length : null, onTime, total: done.length };
}

/** 평균 원가율 = Σ총원가 ÷ Σ수주 배분액 (수주금액 0 인 금형 제외). 없으면 null */
export function avgCostRatio(rows: { contract: number; total: number }[]): number | null {
  const live = rows.filter((r) => r.contract > 0);
  const c = live.reduce((s, r) => s + r.contract, 0);
  return c > 0 ? live.reduce((s, r) => s + r.total, 0) / c : null;
}

/** 손익 상위 n · 하위 n (하위는 상위와 겹치지 않게, 손실 큰 순) */
export function profitRanks<T extends { profit: number }>(rows: T[], n = 5): { top: T[]; bottom: T[] } {
  const sorted = [...rows].sort((a, b) => b.profit - a.profit);
  const top = sorted.slice(0, n);
  const rest = sorted.slice(top.length);
  const bottom = rest.slice(-n).reverse();
  return { top, bottom };
}

/** 월별·유형별 건수 (변경·불량 유형 추이) */
export function countByMonthType<K extends string>(items: { date: string; type: K }[], months: string[], types: readonly K[]): { month: string; counts: Record<K, number>; total: number }[] {
  const rows = months.map((month) => ({ month, counts: Object.fromEntries(types.map((t) => [t, 0])) as Record<K, number>, total: 0 }));
  const idx = new Map(months.map((m, i) => [m, i]));
  for (const x of items) {
    const i = idx.get(x.date.slice(0, 7));
    if (i === undefined || !(x.type in rows[i].counts)) continue;
    rows[i].counts[x.type] += 1;
    rows[i].total += 1;
  }
  return rows;
}

/** "4.2억", "1,250만", "8,000" — 요약 문장용 짧은 금액 */
export function shortWon(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 100_000_000) return `${sign}${(Math.round(a / 10_000_000) / 10).toLocaleString("ko-KR")}억`;
  if (a >= 10_000) return `${sign}${Math.round(a / 10_000).toLocaleString("ko-KR")}만`;
  return `${sign}${a.toLocaleString("ko-KR")}`;
}

/** "+12%", "-3.5%" (null 이면 null) */
export function signedPct(r: number | null): string | null {
  if (r == null) return null;
  const v = Math.round(r * 1000) / 10;
  return `${v > 0 ? "+" : ""}${v.toLocaleString("ko-KR")}%`;
}
