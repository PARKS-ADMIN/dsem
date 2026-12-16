import { describe, expect, it } from "vitest";
import {
  avgCostRatio,
  changeRate,
  countByMonthType,
  daysIn,
  deliveryRate,
  previousPeriod,
  profitRanks,
  reportPeriod,
  shortWon,
  signedPct,
  sumByMonth,
  sumInPeriod,
  yearAgo,
} from "./report";

describe("기간", () => {
  it("이번 달·지난달·분기·올해", () => {
    expect(reportPeriod("month", "2026-12-16")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(reportPeriod("last_month", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(reportPeriod("quarter", "2026-11-05")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(reportPeriod("year", "2026-03-01")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });
  it("직접 선택 (뒤바뀌면 바로잡고, 빠지면 이번 달)", () => {
    expect(reportPeriod("custom", "2026-12-16", "2026-11-01", "2026-11-15")).toEqual({ from: "2026-11-01", to: "2026-11-15" });
    expect(reportPeriod("custom", "2026-12-16", "2026-11-15", "2026-11-01")).toEqual({ from: "2026-11-01", to: "2026-11-15" });
    expect(reportPeriod("custom", "2026-12-16")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("전월·전 분기·전년 비교 기간", () => {
    expect(previousPeriod("month", { from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousPeriod("quarter", { from: "2026-01-01", to: "2026-03-31" })).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(previousPeriod("year", { from: "2026-01-01", to: "2026-12-31" })).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(previousPeriod("custom", { from: "2026-11-11", to: "2026-11-20" })).toEqual({ from: "2026-11-01", to: "2026-11-10" });
    expect(daysIn({ from: "2026-11-11", to: "2026-11-20" })).toBe(10);
    expect(yearAgo({ from: "2028-02-01", to: "2028-02-29" })).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(yearAgo({ from: "2026-12-01", to: "2026-12-31" })).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });
});

describe("KPI", () => {
  it("증감률", () => {
    expect(changeRate(112, 100)).toBeCloseTo(0.12);
    expect(changeRate(5, 0)).toBeNull();
    expect(signedPct(0.12)).toBe("+12%");
    expect(signedPct(-0.035)).toBe("-3.5%");
    expect(signedPct(null)).toBeNull();
  });
  it("기간 합·월별 합", () => {
    const xs = [
      { date: "2026-11-30", amount: 1 },
      { date: "2026-12-01", amount: 10 },
      { date: "2026-12-31", amount: 100 },
    ];
    expect(sumInPeriod(xs, { from: "2026-12-01", to: "2026-12-31" })).toBe(110);
    expect(sumByMonth(xs, ["2026-11", "2026-12"])).toEqual([1, 110]);
  });
  it("납기준수율 = 기간 내 납품 중 납품일 ≤ 납기", () => {
    const p = { from: "2026-12-01", to: "2026-12-31" };
    const r = deliveryRate(
      [
        { due: "2026-12-10", delivered: "2026-12-10" },
        { due: "2026-12-10", delivered: "2026-12-12" },
        { due: "2026-12-31", delivered: "2026-12-20" },
        { due: "2026-11-01", delivered: "2026-11-01" },
        { due: "2026-12-01", delivered: null },
      ],
      p,
    );
    expect(r).toEqual({ rate: 2 / 3, onTime: 2, total: 3 });
    expect(deliveryRate([], p).rate).toBeNull();
  });
  it("평균 원가율 = Σ원가 ÷ Σ수주금액", () => {
    expect(avgCostRatio([{ contract: 100, total: 90 }, { contract: 300, total: 150 }, { contract: 0, total: 999 }])).toBeCloseTo(0.6);
    expect(avgCostRatio([])).toBeNull();
  });
  it("손익 상위·하위 5 (겹치지 않게)", () => {
    const rows = [10, -5, 3, 8, -20, 1, 0].map((profit, i) => ({ id: String(i), profit }));
    const r = profitRanks(rows, 3);
    expect(r.top.map((x) => x.profit)).toEqual([10, 8, 3]);
    expect(r.bottom.map((x) => x.profit)).toEqual([-20, -5, 0]);
    const few = profitRanks(rows.slice(0, 2), 5);
    expect(few.top).toHaveLength(2);
    expect(few.bottom).toHaveLength(0);
  });
  it("변경·불량 유형 월별 건수", () => {
    const r = countByMonthType(
      [
        { date: "2026-12-01", type: "defect" },
        { date: "2026-12-05", type: "defect" },
        { date: "2026-11-05", type: "eo" },
      ],
      ["2026-11", "2026-12"],
      ["eo", "defect"] as const,
    );
    expect(r).toEqual([
      { month: "2026-11", counts: { eo: 1, defect: 0 }, total: 1 },
      { month: "2026-12", counts: { eo: 0, defect: 2 }, total: 2 },
    ]);
  });
  it("짧은 금액", () => {
    expect(shortWon(420_000_000)).toBe("4.2억");
    expect(shortWon(12_500_000)).toBe("1,250만");
    expect(shortWon(8000)).toBe("8,000");
  });
});
