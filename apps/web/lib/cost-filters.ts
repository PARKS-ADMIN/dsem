import type { CostListFilters } from "@/lib/data/costs";

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** ?status=open|done|all&q=&from=&to= (수주일 기준). 기본: 진행 중 */
export function readCostFilters(sp: SP): CostListFilters {
  const s = str(sp.status);
  return { status: s === "done" || s === "all" ? s : "open", q: str(sp.q), from: dateOk(str(sp.from)), to: dateOk(str(sp.to)) };
}

export function costQuery(f: CostListFilters): string {
  const p = new URLSearchParams();
  if (f.status !== "open") p.set("status", f.status);
  if (f.q) p.set("q", f.q);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  const s = p.toString();
  return s ? `?${s}` : "";
}
