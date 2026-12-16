/*
 * 금형 원가(F7) 계산 — PRD 10.4. 원가는 저장하지 않고 작업일보·발주·기타 비용·임률로 매번 계산한다.
 */
import { laborCost, pickRate, type LaborRate, type ReworkLog } from "./changes";

export type CostCategory = "material" | "outsourcing" | "internal" | "other";
export const COST_CATEGORIES: CostCategory[] = ["material", "outsourcing", "internal", "other"];

export type CostLog = ReworkLog; // { minutes, date, equipmentId, processId }
export type CostPoItem = {
  poType: "material" | "standard_part" | "outsourcing";
  poStatus: "draft" | "ordered" | "partial" | "received" | "cancelled";
  amount: number;
};
export type CostAdjustment = { category: CostCategory; amount: number };
export type CostTask = {
  processId: string;
  processName: string;
  equipmentId: string | null;
  plannedMinutes: number | null;
  actualMinutes: number;
  status: "waiting" | "in_progress" | "paused" | "done" | "cancelled";
  outsourced: boolean;
};

export interface MoldCost {
  material: number;
  outsourcing: number;
  internal: number;
  other: number;
  total: number;
  planned: number;
  forecast: number;
  contract: number;
  profit: number;
  /** 총원가 ÷ 수주 배분액 (수주금액 0 이면 null) */
  ratio: number | null;
  /** 총원가 ÷ 계획원가 (계획 0 이면 null) */
  planRatio: number | null;
  byProcess: { name: string; planned: number; actual: number }[];
}

/** 원가에 들어가는 발주: 발주완료·부분입고·입고완료 (작성·취소 제외) */
export function poCounts(status: CostPoItem["poStatus"]): boolean {
  return status === "ordered" || status === "partial" || status === "received";
}

const taskRate = (rates: LaborRate[], t: CostTask, date: string) => pickRate(rates, { date, equipmentId: t.equipmentId, processId: t.processId });

export function moldCost(input: {
  logs: CostLog[];
  poItems: CostPoItem[];
  adjustments: CostAdjustment[];
  tasks: CostTask[];
  rates: LaborRate[];
  contract: number;
  targetCost: number | null;
  today: string;
}): MoldCost {
  const { logs, poItems, adjustments, tasks, rates, today } = input;
  let material = 0;
  let outsourcing = 0;
  for (const i of poItems) {
    if (!poCounts(i.poStatus)) continue;
    if (i.poType === "outsourcing") outsourcing += i.amount;
    else material += i.amount;
  }
  const actualByProcess = new Map<string, number>();
  let internal = 0;
  for (const l of logs) {
    const c = laborCost(l.minutes, pickRate(rates, l));
    internal += c;
    if (l.processId) actualByProcess.set(l.processId, (actualByProcess.get(l.processId) ?? 0) + c);
  }
  let other = 0;
  for (const a of adjustments) {
    if (a.category === "material") material += a.amount;
    else if (a.category === "outsourcing") outsourcing += a.amount;
    else if (a.category === "internal") internal += a.amount;
    else other += a.amount;
  }
  const total = material + outsourcing + internal + other;

  // 공정별 계획(현재 임률) vs 실적, 남은 시간 원가
  const live = tasks.filter((t) => t.status !== "cancelled" && !t.outsourced);
  const plannedByProcess = new Map<string, number>();
  const names = new Map<string, string>();
  let plannedLabor = 0;
  let remaining = 0;
  for (const t of live) {
    names.set(t.processId, t.processName);
    const rate = taskRate(rates, t, today);
    const p = laborCost(t.plannedMinutes ?? 0, rate);
    plannedLabor += p;
    plannedByProcess.set(t.processId, (plannedByProcess.get(t.processId) ?? 0) + p);
    if (t.status !== "done") remaining += laborCost(Math.max((t.plannedMinutes ?? 0) - t.actualMinutes, 0), rate);
  }
  for (const t of tasks) if (!names.has(t.processId)) names.set(t.processId, t.processName);
  const poTotal = poItems.reduce((s, i) => (poCounts(i.poStatus) ? s + i.amount : s), 0);
  const planned = input.targetCost ?? plannedLabor + poTotal;
  const forecast = total + remaining;
  const ids = [...new Set([...plannedByProcess.keys(), ...actualByProcess.keys()])];
  return {
    material,
    outsourcing,
    internal,
    other,
    total,
    planned,
    forecast,
    contract: input.contract,
    profit: input.contract - total,
    ratio: input.contract > 0 ? total / input.contract : null,
    planRatio: planned > 0 ? total / planned : null,
    byProcess: ids
      .map((id) => ({ name: names.get(id) ?? "", planned: plannedByProcess.get(id) ?? 0, actual: actualByProcess.get(id) ?? 0 }))
      .sort((a, b) => b.planned + b.actual - (a.planned + a.actual)),
  };
}

/** 원가율 색: 90% 이상 빨강, 80~90% 노랑 */
export function costRatioTone(ratio: number | null): "bad" | "warn" | null {
  if (ratio == null) return null;
  if (ratio >= 0.9) return "bad";
  if (ratio >= 0.8) return "warn";
  return null;
}

/** 예상 최종원가가 수주 배분액보다 크면 빨강 */
export function forecastOver(c: Pick<MoldCost, "forecast" | "contract">): boolean {
  return c.contract > 0 && c.forecast > c.contract;
}
