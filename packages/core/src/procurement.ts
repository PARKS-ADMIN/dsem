/*
 * 공급조달(F5) 계산 — DB 함수 save_purchase_order 와 같은 규칙.
 * 금액 = 수량 × 단가(원 단위 반올림), 세액 = 공급가 합의 10%(원 미만 버림).
 */
import { daysBetween } from "./orders";

export type PoStatus = "draft" | "ordered" | "partial" | "received" | "cancelled";

export function poLineAmount(qty: number, unitPrice: number): number {
  if (!Number.isFinite(qty) || !Number.isFinite(unitPrice) || qty <= 0 || unitPrice <= 0) return 0;
  return Math.round(qty * unitPrice);
}

export function poTotals(items: { qty: number; unitPrice: number }[]): { supply: number; vat: number; total: number } {
  const supply = items.reduce((s, i) => s + poLineAmount(i.qty, i.unitPrice), 0);
  const vat = Math.floor(supply / 10);
  return { supply, vat, total: supply + vat };
}

/** 아직 다 안 받은 발주인가 (작성·발주완료·부분입고) */
export function poOpen(status: PoStatus): boolean {
  return status === "draft" || status === "ordered" || status === "partial";
}

/** 납기 표시: 지남 = late(빨강), 2일 이내 = soon(노랑), 나머지·끝난 발주 = null */
export function poDueTone(due: string | null, today: string, status: PoStatus): "late" | "soon" | null {
  if (!due || !poOpen(status)) return null;
  const d = daysBetween(today, due);
  if (d < 0) return "late";
  if (d <= 2) return "soon";
  return null;
}

/** 입고 후 상태 (DB 함수와 같은 규칙) */
export function statusAfterReceipt(items: { qty: number; receivedQty: number }[]): "partial" | "received" {
  return items.every((i) => i.receivedQty >= i.qty) ? "received" : "partial";
}
