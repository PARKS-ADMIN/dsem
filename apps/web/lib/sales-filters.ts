type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const uuidOk = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

export const SALES_TABS = ["monthly", "customers", "receivables", "backlog", "ledger"] as const;
export type SalesTab = (typeof SALES_TABS)[number];

export interface SalesFilters {
  tab: SalesTab;
  customer?: string;
  from?: string;
  to?: string;
  paid?: boolean;
  sale?: boolean;
}

/** 주소의 ?tab=&customer=&from=&to= 를 S23 조건으로 */
export function readSalesFilters(sp: SP): SalesFilters {
  const tab = str(sp.tab);
  return {
    tab: SALES_TABS.includes(tab as SalesTab) ? (tab as SalesTab) : "monthly",
    customer: uuidOk(str(sp.customer)),
    from: dateOk(str(sp.from)),
    to: dateOk(str(sp.to)),
    paid: sp.paid === "1",
    sale: sp.sale === "1",
  };
}

/** 조건 → 주소 뒷부분 (완료 알림 표시는 넘기지 않는다) */
export function salesQuery(f: SalesFilters, patch: Record<string, string | undefined> = {}): string {
  const p = new URLSearchParams();
  const merged: Record<string, string | undefined> = { tab: f.tab, customer: f.customer, from: f.from, to: f.to, ...patch };
  for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}
