/*
 * S80 생산현황 모니터링 — 금형 진척 보드의 칸 색 계산 (PRD 7.10).
 * 칸 = 금형 × 공정 단계. 그 단계에 속한 공정(취소 제외)들의 상태로 정한다.
 * 우선순위: 전부 완료 → done(초록) / 계획 종료일이 지났는데 안 끝남 → late(빨강)
 *          / 하나라도 진행·일시정지 → active(파랑 깜빡임) / 나머지 → waiting(회색) / 공정 없음 → null(빈칸)
 * 지연을 진행보다 먼저 보이게 한다 — 진행 중이어도 늦었으면 빨강이 더 중요한 정보다.
 */

export type StageCell = "done" | "late" | "active" | "waiting";

export interface StageTaskLike {
  status: "waiting" | "in_progress" | "paused" | "done" | "cancelled";
  plannedEnd: string | null; // YYYY-MM-DD
}

export function stageCell(tasks: StageTaskLike[], today: string): StageCell | null {
  const live = tasks.filter((t) => t.status !== "cancelled");
  if (live.length === 0) return null;
  if (live.every((t) => t.status === "done")) return "done";
  if (live.some((t) => t.status !== "done" && t.plannedEnd !== null && t.plannedEnd < today)) return "late";
  if (live.some((t) => t.status === "in_progress" || t.status === "paused")) return "active";
  return "waiting";
}

/** 모니터링 보드 열 순서 (PRD: 설계·소재·가공·열처리·조립·T/O·수정·납품). 검사는 공정이 있을 때만 보인다. */
export const MONITOR_STAGES = ["design", "material", "machining", "heat_treat", "assembly", "tryout", "rework", "inspection", "delivery"] as const;
export type MonitorStage = (typeof MONITOR_STAGES)[number];
export const OPTIONAL_STAGES: readonly MonitorStage[] = ["inspection"];

/** 이번 주(월~일, today 포함) 안에 있는 날짜인가 */
export function inThisWeek(date: string, today: string): boolean {
  const d = new Date(`${today}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 월=0
  const mon = new Date(d.getTime() - dow * 86_400_000).toISOString().slice(0, 10);
  const sun = new Date(d.getTime() + (6 - dow) * 86_400_000).toISOString().slice(0, 10);
  return date >= mon && date <= sun;
}
