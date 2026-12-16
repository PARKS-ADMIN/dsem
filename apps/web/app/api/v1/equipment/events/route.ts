import { INGEST_RATE_PER_MIN, latestStatePerCode, parseIngestBody, statusOfEvent } from "@mes/core";
import { NextResponse, type NextRequest } from "next/server";
import { hashApiKey } from "@/lib/api-keys";
import { createAdminClient } from "@/lib/supabase/server";

/*
 * 설비 데이터 수신 API (PRD 7.6, F3-4) — 나중에 CNC·PLC 수집기가 부른다.
 * 헤더 x-api-key(설정 › API 키). 성공 202, 잘못된 키 401, 모르는 설비 코드 422, 분당 600회 초과 429.
 * 받은 신호는 equipment_events 에 쌓고, 설비별 마지막 상태를 equipment.status 에 적는다(자동수집 우선, D-035).
 */

const json = (status: number, body: Record<string, unknown>, headers?: Record<string, string>) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export async function POST(req: NextRequest) {
  const key = req.headers.get("x-api-key")?.trim();
  if (!key) return json(401, { error: "x-api-key 헤더가 없습니다" });

  const db = createAdminClient();
  const { data: apiKey } = await db.from("api_keys").select("id,company_id").eq("key_hash", hashApiKey(key)).is("revoked_at", null).maybeSingle();
  if (!apiKey) return json(401, { error: "API 키가 맞지 않거나 폐기되었습니다" });

  const { data: hits, error: hitErr } = await db.rpc("api_key_hit", { p_key_id: apiKey.id });
  if (hitErr) return json(500, { error: "잠시 후 다시 보내 주세요" });
  if (Number(hits) > INGEST_RATE_PER_MIN) {
    return json(429, { error: `분당 ${INGEST_RATE_PER_MIN}회를 넘었습니다. 1분 뒤 다시 보내 주세요` }, { "retry-after": "60" });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "본문이 JSON 이 아닙니다" });
  }
  const now = Date.now();
  const parsed = parseIngestBody(body, now);
  if (!parsed.ok) return json(parsed.status, { error: parsed.error, ...(parsed.index !== undefined ? { index: parsed.index } : {}) });

  const companyId = apiKey.company_id as string;
  const codes = [...new Set(parsed.events.map((e) => e.code))];
  const { data: eqs } = await db.from("equipment").select("id,code,status_changed_at,status_source").eq("company_id", companyId).eq("active", true).in("code", codes);
  const byCode = new Map((eqs ?? []).map((e) => [e.code as string, e]));
  const unknown = codes.filter((c) => !byCode.has(c));
  if (unknown.length) return json(422, { error: "등록되지 않은 설비 코드입니다", unknown_codes: unknown });

  const { error } = await db.from("equipment_events").insert(
    parsed.events.map((e) => ({
      company_id: companyId,
      equipment_id: byCode.get(e.code)!.id,
      event: e.event,
      program: e.program,
      value: e.value,
      occurred_at: new Date(e.occurredAt).toISOString(),
    })),
  );
  if (error) return json(500, { error: "저장하지 못했습니다. 잠시 후 다시 보내 주세요" });

  // 설비 상태 칸: 이미 적힌 자동수집 상태보다 새 신호일 때만
  await Promise.all(
    [...latestStatePerCode(parsed.events)].map(([code, e]) => {
      const eq = byCode.get(code)!;
      const prev = eq.status_source === "api" && eq.status_changed_at ? Date.parse(eq.status_changed_at as string) : -Infinity;
      if (e.occurredAt < prev) return null;
      return db
        .from("equipment")
        .update({ status: statusOfEvent(e.event), status_changed_at: new Date(e.occurredAt).toISOString(), status_source: "api" })
        .eq("company_id", companyId)
        .eq("id", eq.id);
    }),
  );

  return json(202, { accepted: parsed.events.length });
}
