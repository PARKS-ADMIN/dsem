import type { ChangeListFilters } from "@/lib/data/changes";
import { CHANGE_STATUSES, CHANGE_TYPES, type ChangeStatus, type ChangeType } from "@/lib/types";

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** 주소의 ?type=&status=&q=&from=&to=&bill= 를 변경 목록 조건으로 */
export function readChangeFilters(sp: SP): ChangeListFilters {
  const type = str(sp.type);
  const status = str(sp.status);
  const bill = str(sp.bill);
  return {
    type: CHANGE_TYPES.includes(type as ChangeType) ? (type as ChangeType) : undefined,
    status: CHANGE_STATUSES.includes(status as ChangeStatus) ? (status as ChangeStatus) : undefined,
    q: str(sp.q),
    from: dateOk(str(sp.from)),
    to: dateOk(str(sp.to)),
    billable: bill === "billable" || bill === "unbilled" ? bill : undefined,
  };
}

/** 조건 → 주소 뒷부분 */
export function changeQuery(f: ChangeListFilters, patch: Record<string, string | undefined> = {}): string {
  const p = new URLSearchParams();
  const merged: Record<string, string | undefined> = { type: f.type, status: f.status, q: f.q, from: f.from, to: f.to, bill: f.billable, ...patch };
  for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}
