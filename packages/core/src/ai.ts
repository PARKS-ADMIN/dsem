/**
 * M6 AI 검색에서 쓰는 순수 계산 (PRD 9장).
 * AI 는 기간을 날짜로 계산하지 않고 '이번 주' 같은 낱말(AI_PERIODS)만 고른다 → 날짜는 여기서 정한다.
 * 이름(작업자·설비·거래처)은 여기서 찾아 후보가 여럿이면 되묻는다(F10-4).
 */
import { addDays } from "./calendar";
import type { Period } from "./report";

export const AI_PERIODS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "next_week",
  "this_month",
  "last_month",
  "next_month",
  "this_quarter",
  "this_year",
  "last_year",
] as const;
export type AiPeriodKind = (typeof AI_PERIODS)[number];

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1~12
/** 0=일 … 6=토 */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** 낱말 → 기간. 주는 월~일 (PRD 9.2) */
export function aiPeriod(kind: AiPeriodKind, today: string): Period {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  const month = (yy: number, mm: number): Period => {
    if (mm < 1) return month(yy - 1, mm + 12);
    if (mm > 12) return month(yy + 1, mm - 12);
    return { from: `${yy}-${pad(mm)}-01`, to: `${yy}-${pad(mm)}-${pad(lastDay(yy, mm))}` };
  };
  switch (kind) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "this_week":
      return { from: monday, to: addDays(monday, 6) };
    case "last_week":
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "next_week":
      return { from: addDays(monday, 7), to: addDays(monday, 13) };
    case "this_month":
      return month(y, m);
    case "last_month":
      return month(y, m - 1);
    case "next_month":
      return month(y, m + 1);
    case "this_quarter": {
      const q = Math.floor((m - 1) / 3);
      return { from: month(y, q * 3 + 1).from, to: month(y, q * 3 + 3).to };
    }
    case "this_year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case "last_year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  }
}

const dateOk = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** 도구 입력의 period / from / to → 기간 (없으면 null). 날짜가 거꾸로면 바꾼다 */
export function resolvePeriod(input: { period?: unknown; from?: unknown; to?: unknown }, today: string): Period | null {
  if (typeof input.period === "string" && (AI_PERIODS as readonly string[]).includes(input.period)) return aiPeriod(input.period as AiPeriodKind, today);
  const f = dateOk(input.from) ? input.from : null;
  const t = dateOk(input.to) ? input.to : null;
  if (!f && !t) return null;
  const from = f ?? t!;
  const to = t ?? f!;
  return from <= to ? { from, to } : { from: to, to: from };
}

/** 조건 칩 글자: "12/14~12/20", 하루면 "12/14" */
export function periodText(p: Period): string {
  const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const withYear = p.from.slice(0, 4) !== p.to.slice(0, 4);
  const f = withYear ? p.from : md(p.from);
  const t = withYear ? p.to : md(p.to);
  return p.from === p.to ? f : `${f}~${t}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s()㈜·._-]/g, "").replace(/\(주\)|주식회사/g, "");
function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
/** 두 글자 묶음 겹침 (0~1) */
export function similarity(a: string, b: string): number {
  const x = bigrams(norm(a));
  const y = bigrams(norm(b));
  if (x.size === 0 || y.size === 0) return norm(a) === norm(b) ? 1 : 0;
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return (2 * both) / (x.size + y.size);
}

export type NameMatch<T> = { kind: "none" } | { kind: "one"; item: T } | { kind: "many"; items: T[] };

/**
 * 이름 찾기: 똑같은 이름 → 그것, 이름에 들어 있으면 후보, 아니면 비슷한 것(0.4 이상).
 * 후보가 하나면 바로 쓰고, 여럿이면 되묻는다. "3호기" → [MCT 3호기, 와이어 3호기]
 */
export function matchName<T extends { name: string }>(query: string, items: T[], max = 6): NameMatch<T> {
  const q = norm(query);
  if (!q) return { kind: "none" };
  const exact = items.filter((i) => norm(i.name) === q);
  if (exact.length === 1) return { kind: "one", item: exact[0] };
  if (exact.length > 1) return { kind: "many", items: exact.slice(0, max) };
  let found = items.filter((i) => norm(i.name).includes(q) || (q.length >= 2 && q.includes(norm(i.name)) && norm(i.name).length >= 2));
  if (found.length === 0)
    found = items
      .map((i) => ({ i, s: similarity(query, i.name) }))
      .filter((x) => x.s >= 0.4)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.i);
  if (found.length === 0) return { kind: "none" };
  if (found.length === 1) return { kind: "one", item: found[0] };
  return { kind: "many", items: found.slice(0, max) };
}
