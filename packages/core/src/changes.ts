/*
 * 변경이력(F6) 계산 — 재작업 실제 시간·원가, 미청구 합계, 유형·공정·사유 통계.
 * 임률 선택은 PRD 10.4: 설비 임률 → 공정 임률 → 회사 기본, 작업일 이전 가장 최근 적용일.
 */

export type ChangeType = "eo" | "customer_request" | "defect" | "tryout_issue" | "other";
export type ChangeStatus = "open" | "in_progress" | "done";
export const CHANGE_TYPES: ChangeType[] = ["eo", "customer_request", "defect", "tryout_issue", "other"];

export type LaborRate = {
  targetType: "company" | "process" | "equipment";
  targetId: string | null;
  ratePerHour: number;
  effectiveFrom: string; // YYYY-MM-DD
};

function latest(rates: LaborRate[], date: string): LaborRate | null {
  let best: LaborRate | null = null;
  for (const r of rates) {
    if (r.effectiveFrom > date) continue;
    if (!best || r.effectiveFrom > best.effectiveFrom) best = r;
  }
  return best;
}

/** 시간당 임률(원). 맞는 임률이 없으면 0 */
export function pickRate(
  rates: LaborRate[],
  q: { date: string; equipmentId?: string | null; processId?: string | null },
): number {
  const eq = q.equipmentId ? latest(rates.filter((r) => r.targetType === "equipment" && r.targetId === q.equipmentId), q.date) : null;
  if (eq) return eq.ratePerHour;
  const pr = q.processId ? latest(rates.filter((r) => r.targetType === "process" && r.targetId === q.processId), q.date) : null;
  if (pr) return pr.ratePerHour;
  return latest(rates.filter((r) => r.targetType === "company"), q.date)?.ratePerHour ?? 0;
}

/** 작업 시간(분) × 임률 → 원 (반올림) */
export function laborCost(minutes: number, ratePerHour: number): number {
  if (!(minutes > 0) || !(ratePerHour > 0)) return 0;
  return Math.round((minutes * ratePerHour) / 60);
}

export type ReworkLog = { minutes: number; date: string; equipmentId: string | null; processId: string | null };

/** 재작업 공정 작업일보 → 실제 추가 시간·내부 원가 */
export function reworkActual(logs: ReworkLog[], rates: LaborRate[]): { minutes: number; cost: number } {
  let minutes = 0;
  let cost = 0;
  for (const l of logs) {
    if (!(l.minutes > 0)) continue;
    minutes += l.minutes;
    cost += laborCost(l.minutes, pickRate(rates, l));
  }
  return { minutes, cost };
}

/** 미청구 합계: 청구 대상인데 아직 청구 안 한 금액 */
export function unbilledTotal(rows: { billable: boolean; billed: boolean; billAmount: number | null }[]): number {
  return rows.reduce((s, r) => (r.billable && !r.billed ? s + (r.billAmount ?? 0) : s), 0);
}

/** 이름별 건수 상위 n개 (많은 순, 같으면 이름 순). 빈 이름은 뺀다 */
export function topCounts(names: (string | null | undefined)[], n = 3): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const x of names) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"))
    .slice(0, n);
}

/** 유형별 건수 (5가지 모두, 0 포함) */
export function countByType(types: ChangeType[]): Record<ChangeType, number> {
  const out = Object.fromEntries(CHANGE_TYPES.map((t) => [t, 0])) as Record<ChangeType, number>;
  for (const t of types) out[t] += 1;
  return out;
}
