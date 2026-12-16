/**
 * 설비 수신 API 본문 검사 (PRD 7.6 `POST /api/v1/equipment/events`)
 * { equipment_code, event, program?, value?, occurred_at? } 하나 또는 최대 100개 배열
 */
import type { EquipmentEventType } from "./equipment";

export const INGEST_MAX_BATCH = 100;
export const INGEST_RATE_PER_MIN = 600;
/** 이보다 오래된 신호는 받지 않는다 (수집기 시계가 틀렸거나 잘못 보낸 것) */
export const INGEST_MAX_AGE_MS = 7 * 86_400_000;
/** 수집기 시계가 조금 빠른 것은 봐준다 */
export const INGEST_FUTURE_SKEW_MS = 5 * 60_000;

const EVENTS: EquipmentEventType[] = ["RUN", "IDLE", "STOP", "ALARM", "COUNT"];

export interface IngestEvent {
  code: string;
  event: EquipmentEventType;
  program: string | null;
  value: string | null;
  occurredAt: number;
}

export type IngestParse = { ok: true; events: IngestEvent[] } | { ok: false; status: 400 | 422; error: string; index?: number };

const str = (v: unknown, max: number): string | null | undefined => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v).slice(0, max);
  if (typeof v === "string") return v.trim().slice(0, max) || null;
  return undefined; // 형식 오류
};

export function parseIngestBody(body: unknown, nowMs: number): IngestParse {
  const list = Array.isArray(body) ? body : body && typeof body === "object" ? [body] : null;
  if (!list) return { ok: false, status: 400, error: "본문은 JSON 객체 또는 배열이어야 합니다" };
  if (list.length === 0) return { ok: false, status: 400, error: "보낼 신호가 없습니다" };
  if (list.length > INGEST_MAX_BATCH) return { ok: false, status: 400, error: `한 번에 최대 ${INGEST_MAX_BATCH}개까지 보낼 수 있습니다` };

  const events: IngestEvent[] = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i] as Record<string, unknown>;
    if (!r || typeof r !== "object" || Array.isArray(r)) return { ok: false, status: 400, error: "각 항목은 JSON 객체여야 합니다", index: i };
    const code = typeof r.equipment_code === "string" ? r.equipment_code.trim() : "";
    if (!code) return { ok: false, status: 422, error: "equipment_code 가 없습니다", index: i };
    const event = typeof r.event === "string" ? (r.event.trim().toUpperCase() as EquipmentEventType) : null;
    if (!event || !EVENTS.includes(event)) return { ok: false, status: 422, error: `event 는 ${EVENTS.join("·")} 중 하나여야 합니다`, index: i };
    const program = str(r.program, 100);
    const value = str(r.value, 200);
    if (program === undefined || value === undefined) return { ok: false, status: 422, error: "program·value 는 글자나 숫자여야 합니다", index: i };
    let occurredAt = nowMs;
    if (r.occurred_at !== undefined && r.occurred_at !== null && r.occurred_at !== "") {
      const ms = typeof r.occurred_at === "string" ? Date.parse(r.occurred_at) : NaN;
      if (Number.isNaN(ms) || !/(Z|[+-]\d{2}:?\d{2})$/.test(String(r.occurred_at))) {
        return { ok: false, status: 422, error: "occurred_at 은 시간대가 있는 ISO 시각이어야 합니다 (예: 2026-12-15T09:12:30+09:00)", index: i };
      }
      if (ms > nowMs + INGEST_FUTURE_SKEW_MS) return { ok: false, status: 422, error: "occurred_at 이 지금보다 뒤입니다", index: i };
      if (ms < nowMs - INGEST_MAX_AGE_MS) return { ok: false, status: 422, error: "occurred_at 이 7일보다 오래되었습니다", index: i };
      occurredAt = ms;
    }
    if (event === "COUNT" && value !== null && !/^-?\d+(\.\d+)?$/.test(value)) {
      return { ok: false, status: 422, error: "COUNT 의 value 는 숫자여야 합니다", index: i };
    }
    events.push({ code, event, program, value, occurredAt });
  }
  return { ok: true, events };
}

/** 설비별 마지막 상태 신호 (COUNT 제외). 설비 상태 칸을 갱신할 때 쓴다 */
export function latestStatePerCode(events: IngestEvent[]): Map<string, IngestEvent> {
  const out = new Map<string, IngestEvent>();
  for (const e of events) {
    if (e.event === "COUNT") continue;
    const cur = out.get(e.code);
    if (!cur || e.occurredAt >= cur.occurredAt) out.set(e.code, e);
  }
  return out;
}

/** 신호 → 설비 상태 칸 값 */
export function statusOfEvent(event: EquipmentEventType): "running" | "idle" | "stopped" {
  return event === "RUN" ? "running" : event === "IDLE" ? "idle" : "stopped";
}
