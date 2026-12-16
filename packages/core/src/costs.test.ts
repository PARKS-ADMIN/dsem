import { describe, expect, it } from "vitest";
import type { LaborRate } from "./changes";
import { costRatioTone, forecastOver, moldCost, type CostTask } from "./costs";

const rates: LaborRate[] = [
  { targetType: "company", targetId: null, ratePerHour: 40000, effectiveFrom: "2026-01-01" },
  { targetType: "equipment", targetId: "mct2", ratePerHour: 60000, effectiveFrom: "2026-01-01" },
  { targetType: "equipment", targetId: "mct2", ratePerHour: 70000, effectiveFrom: "2026-12-10" },
  { targetType: "process", targetId: "design", ratePerHour: 50000, effectiveFrom: "2026-01-01" },
];
const base = { poItems: [], adjustments: [], tasks: [] as CostTask[], rates, contract: 0, targetCost: null, today: "2026-12-16" };

describe("moldCost (PRD 10.4)", () => {
  it("★ MCT 2호기 120분 × 60,000원 → 내부공정비 120,000원", () => {
    const c = moldCost({ ...base, logs: [{ minutes: 120, date: "2026-12-01", equipmentId: "mct2", processId: "mct" }] });
    expect(c.internal).toBe(120000);
  });
  it("임률을 바꿔도 적용 시작일 이전 작업일보는 그대로", () => {
    const c = moldCost({
      ...base,
      logs: [
        { minutes: 60, date: "2026-12-09", equipmentId: "mct2", processId: "mct" },
        { minutes: 60, date: "2026-12-10", equipmentId: "mct2", processId: "mct" },
      ],
    });
    expect(c.internal).toBe(60000 + 70000);
  });
  it("작성·취소 발주는 빼고, 자재·표준품 = 재료비, 외주 = 외주가공비", () => {
    const c = moldCost({
      ...base,
      logs: [],
      poItems: [
        { poType: "material", poStatus: "ordered", amount: 1000 },
        { poType: "standard_part", poStatus: "received", amount: 200 },
        { poType: "material", poStatus: "draft", amount: 99999 },
        { poType: "material", poStatus: "cancelled", amount: 99999 },
        { poType: "outsourcing", poStatus: "partial", amount: 500 },
      ],
    });
    expect([c.material, c.outsourcing, c.total]).toEqual([1200, 500, 1700]);
  });
  it("기타 비용은 항목별 칸에 더한다", () => {
    const c = moldCost({
      ...base,
      logs: [],
      adjustments: [
        { category: "other", amount: 300 },
        { category: "material", amount: 100 },
        { category: "internal", amount: -50 },
      ],
    });
    expect([c.material, c.internal, c.other, c.total]).toEqual([100, -50, 300, 350]);
  });
  it("계획원가·예상 최종원가·손익·원가율", () => {
    const tasks: CostTask[] = [
      { processId: "design", processName: "설계", equipmentId: null, plannedMinutes: 600, actualMinutes: 600, status: "done", outsourced: false },
      { processId: "mct", processName: "MCT", equipmentId: "mct2", plannedMinutes: 480, actualMinutes: 120, status: "in_progress", outsourced: false },
      { processId: "heat", processName: "열처리", equipmentId: null, plannedMinutes: 480, actualMinutes: 0, status: "waiting", outsourced: true },
      { processId: "x", processName: "취소", equipmentId: null, plannedMinutes: 999, actualMinutes: 0, status: "cancelled", outsourced: false },
    ];
    const c = moldCost({
      ...base,
      tasks,
      contract: 1_000_000,
      logs: [
        { minutes: 600, date: "2026-12-01", equipmentId: null, processId: "design" },
        { minutes: 120, date: "2026-12-11", equipmentId: "mct2", processId: "mct" },
      ],
      poItems: [{ poType: "outsourcing", poStatus: "ordered", amount: 100000 }],
    });
    // 내부: 설계 600분×50,000 = 500,000, MCT 120분×70,000 = 140,000
    expect(c.internal).toBe(640000);
    expect(c.total).toBe(740000);
    // 계획: 설계 500,000 + MCT 480분×70,000(오늘 임률) 560,000 + 발주 100,000
    expect(c.planned).toBe(1160000);
    // 예상: 남은 MCT 360분 × 70,000 = 420,000
    expect(c.forecast).toBe(1160000);
    expect(c.profit).toBe(260000);
    expect(c.ratio).toBeCloseTo(0.74);
    expect(forecastOver(c)).toBe(true);
    expect(c.byProcess.find((p) => p.name === "MCT")).toEqual({ name: "MCT", planned: 560000, actual: 140000 });
    expect(c.byProcess.some((p) => p.name === "열처리" || p.name === "취소")).toBe(false);
  });
  it("목표원가가 있으면 계획원가 = 목표원가", () => {
    expect(moldCost({ ...base, logs: [], targetCost: 5000 }).planned).toBe(5000);
  });
  it("수주금액 0 이면 원가율 없음", () => {
    const c = moldCost({ ...base, logs: [] });
    expect(c.ratio).toBeNull();
    expect(forecastOver(c)).toBe(false);
  });
});

describe("원가율 색", () => {
  it("경계값", () => {
    expect(costRatioTone(0.7999)).toBeNull();
    expect(costRatioTone(0.8)).toBe("warn");
    expect(costRatioTone(0.8999)).toBe("warn");
    expect(costRatioTone(0.9)).toBe("bad");
    expect(costRatioTone(null)).toBeNull();
  });
});
