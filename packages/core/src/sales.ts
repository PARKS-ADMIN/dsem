/**
 * 매출·수금·미수 계산 (PRD 10.8). 저장하지 않고 화면을 열 때 계산한다.
 */
import { daysBetween } from "./orders";

export interface SaleLine {
  id: string;
  orderId: string;
  customerId: string;
  salesDate: string;
  supply: number;
  vat: number;
  status: "normal" | "cancelled";
  /** 이 매출에 배분된 수금 합계 */
  allocated: number;
}

/** 매출 1건의 미수금 = 공급가 + 세액 − 배분된 수금 (취소는 0) */
export function saleOutstanding(s: SaleLine): number {
  if (s.status === "cancelled") return 0;
  return Math.max(0, s.supply + s.vat - s.allocated);
}

export const AGING_BUCKETS = ["d30", "d60", "d90", "over90"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/** 경과일 구간: 30일 이내 / 31~60 / 61~90 / 90일 넘음 */
export function agingBucket(days: number): AgingBucket {
  if (days <= 30) return "d30";
  if (days <= 60) return "d60";
  if (days <= 90) return "d90";
  return "over90";
}

export interface CustomerReceivable {
  customerId: string;
  balance: number;
  /** 아직 다 못 받은 매출 중 가장 오래된 것의 경과일 */
  oldestDays: number;
  buckets: Record<AgingBucket, number>;
  count: number;
}

/** S23 미수금 탭: 고객사별 잔액·가장 오래된 경과일·구간별 금액 (잔액 큰 순) */
export function receivablesByCustomer(sales: SaleLine[], today: string): CustomerReceivable[] {
  const map = new Map<string, CustomerReceivable>();
  for (const s of sales) {
    const out = saleOutstanding(s);
    if (out <= 0) continue;
    const days = Math.max(0, daysBetween(s.salesDate, today));
    const r = map.get(s.customerId) ?? { customerId: s.customerId, balance: 0, oldestDays: 0, buckets: { d30: 0, d60: 0, d90: 0, over90: 0 }, count: 0 };
    r.balance += out;
    r.oldestDays = Math.max(r.oldestDays, days);
    r.buckets[agingBucket(days)] += out;
    r.count += 1;
    map.set(s.customerId, r);
  }
  return [...map.values()].sort((a, b) => b.balance - a.balance || b.oldestDays - a.oldestDays);
}

/** 오늘이 속한 달까지 최근 n개월 ["2026-01", …, "2026-12"] */
export function monthsBack(today: string, n: number): string[] {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7) - 1;
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** 월별 매출(공급가, 취소 제외) */
export function monthlySales(sales: SaleLine[], months: string[]): { month: string; supply: number; count: number }[] {
  const idx = new Map(months.map((m, i) => [m, i]));
  const out = months.map((month) => ({ month, supply: 0, count: 0 }));
  for (const s of sales) {
    if (s.status === "cancelled") continue;
    const i = idx.get(s.salesDate.slice(0, 7));
    if (i === undefined) continue;
    out[i].supply += s.supply;
    out[i].count += 1;
  }
  return out;
}

/** 고객사별 매출(공급가)과 비중 — 큰 순 */
export function salesByCustomer(sales: SaleLine[]): { customerId: string; supply: number; share: number }[] {
  const map = new Map<string, number>();
  let total = 0;
  for (const s of sales) {
    if (s.status === "cancelled") continue;
    map.set(s.customerId, (map.get(s.customerId) ?? 0) + s.supply);
    total += s.supply;
  }
  return [...map.entries()]
    .map(([customerId, supply]) => ({ customerId, supply, share: total > 0 ? supply / total : 0 }))
    .sort((a, b) => b.supply - a.supply);
}

export interface OrderSalesSummary {
  /** 매출액 (공급가 합, 취소 제외) */
  supply: number;
  /** 계산서 합계 (공급가 + 세액) */
  billed: number;
  received: number;
  outstanding: number;
}

/** 수주별 매출액·수금·미수 (S20 목록·S22 상세) */
export function salesByOrder(sales: SaleLine[]): Map<string, OrderSalesSummary> {
  const map = new Map<string, OrderSalesSummary>();
  for (const s of sales) {
    if (s.status === "cancelled") continue;
    const r = map.get(s.orderId) ?? { supply: 0, billed: 0, received: 0, outstanding: 0 };
    r.supply += s.supply;
    r.billed += s.supply + s.vat;
    r.received += s.allocated;
    r.outstanding += saleOutstanding(s);
    map.set(s.orderId, r);
  }
  return map;
}

/** 수주잔고 = 진행 중 수주의 수주금액 − 그 수주의 매출 공급가 */
export function orderBacklog(order: { status: string; amount: number }, salesSupply: number): number {
  if (order.status !== "in_progress") return 0;
  return order.amount - salesSupply;
}

/**
 * S25 수금 등록: 받은 금액을 오래된 매출부터 채운다.
 * 반환: 매출 id → 배분액 (0 은 빠짐). 남은 금액은 선수금(어디에도 배분 안 됨).
 */
export function autoAllocate(amount: number, items: { id: string; outstanding: number }[]): Record<string, number> {
  let left = Math.max(0, Math.floor(amount));
  const out: Record<string, number> = {};
  for (const it of items) {
    if (left <= 0) break;
    const v = Math.min(left, Math.max(0, it.outstanding));
    if (v > 0) {
      out[it.id] = v;
      left -= v;
    }
  }
  return out;
}

/** 배분 확인: 매출별 미수 넘음 / 합계가 수금액 넘음 */
export function allocationErrors(
  amount: number,
  allocs: { id: string; amount: number; outstanding: number }[],
): { overSales: string[]; overPayment: boolean; sum: number } {
  const overSales = allocs.filter((a) => a.amount > a.outstanding).map((a) => a.id);
  const sum = allocs.reduce((s, a) => s + Math.max(0, a.amount), 0);
  return { overSales, overPayment: sum > amount, sum };
}

// ─────────────────────────────────────────────
// 엑셀에서 붙여넣기 (S20 [엑셀에서 붙여넣기])
// 열 순서: 고객사 | 수주일 | 차종·프로젝트 | 품번 | 품명 | 납기 | 수주금액
// ─────────────────────────────────────────────
export interface PastedOrder {
  line: number;
  customer: string;
  order_date: string;
  project_name: string;
  part_no: string;
  part_name: string;
  due_date: string;
  amount: number;
  errors: ("customer" | "order_date" | "part_name" | "due_date" | "amount")[];
}

/** "2026-12-01", "2026.12.1", "2026/12/01", "20261201" → "2026-12-01". 못 읽으면 null */
export function parseLooseDate(v: string): string | null {
  const s = v.trim().replace(/\.$/, "");
  let m = s.match(/^(\d{4})[-./\s]+(\d{1,2})[-./\s]+(\d{1,2})$/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "12,500,000", "12500000원", "₩12,500,000" → 12500000. 빈칸은 0, 못 읽으면 null */
export function parseLooseAmount(v: string): number | null {
  const s = v.replace(/[,\s원₩]/g, "");
  if (s === "") return 0;
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n <= 1_000_000_000_000 ? n : null;
}

export function parseOrderPaste(text: string, today: string): PastedOrder[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: PastedOrder[] = [];
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const c = raw.split("\t").map((x) => x.trim());
    // 제목 줄은 건너뛴다
    if (i === 0 && /고객/.test(c[0] ?? "")) return;
    const errors: PastedOrder["errors"] = [];
    const customer = c[0] ?? "";
    if (!customer) errors.push("customer");
    const od = (c[1] ?? "") === "" ? today : parseLooseDate(c[1]);
    if (!od) errors.push("order_date");
    const part_name = c[4] ?? "";
    if (!part_name) errors.push("part_name");
    const due = parseLooseDate(c[5] ?? "");
    if (!due) errors.push("due_date");
    const amount = parseLooseAmount(c[6] ?? "");
    if (amount === null) errors.push("amount");
    out.push({
      line: i + 1,
      customer: customer.slice(0, 100),
      order_date: od ?? "",
      project_name: (c[2] ?? "").slice(0, 100),
      part_no: (c[3] ?? "").slice(0, 60),
      part_name: part_name.slice(0, 100),
      due_date: due ?? "",
      amount: amount ?? 0,
      errors,
    });
  });
  return out;
}
