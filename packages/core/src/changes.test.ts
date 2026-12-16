import { describe, expect, it } from "vitest";
import { countByType, laborCost, pickRate, reworkActual, topCounts, unbilledTotal, type LaborRate } from "./changes";

const rates: LaborRate[] = [
  { targetType: "company", targetId: null, ratePerHour: 30000, effectiveFrom: "2026-01-01" },
  { targetType: "company", targetId: null, ratePerHour: 33000, effectiveFrom: "2026-12-01" },
  { targetType: "process", targetId: "mct", ratePerHour: 50000, effectiveFrom: "2026-01-01" },
  { targetType: "equipment", targetId: "e1", ratePerHour: 80000, effectiveFrom: "2026-06-01" },
];

describe("pickRate (PRD 10.4)", () => {
  it("설비 → 공정 → 회사 순", () => {
    expect(pickRate(rates, { date: "2026-12-10", equipmentId: "e1", processId: "mct" })).toBe(80000);
    expect(pickRate(rates, { date: "2026-12-10", equipmentId: "e2", processId: "mct" })).toBe(50000);
    expect(pickRate(rates, { date: "2026-12-10", processId: "lathe" })).toBe(33000);
  });
  it("작업일 이전 가장 최근 적용일", () => {
    expect(pickRate(rates, { date: "2026-11-30" })).toBe(30000);
    expect(pickRate(rates, { date: "2026-05-31", equipmentId: "e1", processId: "mct" })).toBe(50000);
    expect(pickRate(rates, { date: "2025-12-31" })).toBe(0);
  });
});

describe("재작업 실제 시간·원가", () => {
  it("분 × 임률 / 60, 반올림", () => {
    expect(laborCost(90, 50000)).toBe(75000);
    expect(laborCost(1, 33333)).toBe(556);
    expect(laborCost(0, 50000)).toBe(0);
  });
  it("작업일보 합계", () => {
    expect(
      reworkActual(
        [
          { minutes: 120, date: "2026-12-10", equipmentId: "e1", processId: "mct" },
          { minutes: 60, date: "2026-12-11", equipmentId: null, processId: null },
          { minutes: 0, date: "2026-12-11", equipmentId: null, processId: null },
        ],
        rates,
      ),
    ).toEqual({ minutes: 180, cost: 160000 + 33000 });
  });
});

describe("통계", () => {
  it("미청구 합계", () => {
    expect(
      unbilledTotal([
        { billable: true, billed: false, billAmount: 1200000 },
        { billable: true, billed: true, billAmount: 500000 },
        { billable: false, billed: false, billAmount: 999 },
        { billable: true, billed: false, billAmount: null },
      ]),
    ).toBe(1200000);
  });
  it("상위 3개", () => {
    expect(topCounts(["치수", "버", "치수", null, "긁힘", "버", "치수", "균열"])).toEqual([
      { name: "치수", count: 3 },
      { name: "버", count: 2 },
      { name: "균열", count: 1 },
    ]);
  });
  it("유형별 건수", () => {
    expect(countByType(["defect", "defect", "eo"])).toEqual({ eo: 1, customer_request: 0, defect: 2, tryout_issue: 0, other: 0 });
  });
});
