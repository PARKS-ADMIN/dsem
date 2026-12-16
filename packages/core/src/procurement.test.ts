import { describe, expect, it } from "vitest";
import { poDueTone, poLineAmount, poTotals, statusAfterReceipt } from "./procurement";

describe("발주 금액", () => {
  it("수량×단가, 원 단위 반올림", () => {
    expect(poLineAmount(2.5, 1001)).toBe(2503);
    expect(poLineAmount(0, 1000)).toBe(0);
  });
  it("세액은 공급가 합의 10% 버림 — DB 테스트와 같은 값", () => {
    expect(poTotals([{ qty: 1, unitPrice: 1234567 }, { qty: 4, unitPrice: 25000 }])).toEqual({ supply: 1334567, vat: 133456, total: 1468023 });
  });
});

describe("발주 납기 색", () => {
  const T = "2026-12-16";
  it("지나면 빨강, 2일 이내 노랑", () => {
    expect(poDueTone("2026-12-15", T, "ordered")).toBe("late");
    expect(poDueTone("2026-12-18", T, "partial")).toBe("soon");
    expect(poDueTone(T, T, "draft")).toBe("soon");
    expect(poDueTone("2026-12-19", T, "ordered")).toBeNull();
  });
  it("입고완료·취소·납기 없음은 표시 안 함", () => {
    expect(poDueTone("2026-12-01", T, "received")).toBeNull();
    expect(poDueTone("2026-12-01", T, "cancelled")).toBeNull();
    expect(poDueTone(null, T, "ordered")).toBeNull();
  });
});

describe("입고 후 상태", () => {
  it("전부 받으면 입고완료, 아니면 부분입고", () => {
    expect(statusAfterReceipt([{ qty: 1, receivedQty: 1 }, { qty: 4, receivedQty: 4 }])).toBe("received");
    expect(statusAfterReceipt([{ qty: 1, receivedQty: 1 }, { qty: 4, receivedQty: 2 }])).toBe("partial");
  });
});
