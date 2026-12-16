import type { OrderListFilters } from "@/lib/data/orders";
import { MOLD_STATUSES, ORDER_STATUSES, type MoldStatus, type OrderStatus } from "@/lib/types";

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** 주소의 ?status=…&customer=… 를 수주 목록 조건으로 */
export function readOrderFilters(sp: SP): OrderListFilters {
  const status = str(sp.status);
  return {
    status: status === "all" || ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderListFilters["status"]) : "in_progress",
    customer: str(sp.customer),
    q: str(sp.q),
    from: dateOk(str(sp.from)),
    to: dateOk(str(sp.to)),
  };
}

export interface MoldListFilters {
  status?: MoldStatus;
  customer?: string;
  q?: string;
  late?: boolean;
  soon?: boolean;
  cancelled?: boolean;
  /** 납기 기간 (AI 검색 [화면에서 열기]) */
  dueFrom?: string;
  dueTo?: string;
  signal?: "red" | "yellow" | "green";
  view: "table" | "kanban";
}

export function readMoldFilters(sp: SP): MoldListFilters {
  const status = str(sp.status);
  return {
    status: MOLD_STATUSES.includes(status as MoldStatus) || status === "cancelled" ? (status as MoldStatus) : undefined,
    customer: str(sp.customer),
    q: str(sp.q),
    late: sp.late === "1",
    soon: sp.soon === "1",
    cancelled: sp.cancelled === "1",
    dueFrom: dateOk(str(sp.due_from)),
    dueTo: dateOk(str(sp.due_to)),
    signal: sp.signal === "red" || sp.signal === "yellow" || sp.signal === "green" ? sp.signal : undefined,
    view: sp.view === "kanban" ? "kanban" : "table",
  };
}

/** 엑셀이 한글을 깨뜨리지 않게 BOM 을 붙인 CSV */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}
