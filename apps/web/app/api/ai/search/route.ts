import { NextResponse, type NextRequest } from "next/server";
import { aiEnabled, aiSearch, keywordSearch, type SearchResult } from "@/lib/ai/search";
import type { ToolCtx } from "@/lib/ai/tools";
import { getContext } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

/** S95 AI 검색 (PRD 9.1). 로그인한 사용자의 세션으로 읽으므로 RLS 가 그대로 적용된다. 데이터는 읽기만 한다 */
export async function POST(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active") return NextResponse.json({ error: t("common.noPermission") }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, 500) : "";
  if (!question) return NextResponse.json({ error: t("ai.empty") }, { status: 400 });

  const db = await createClient();
  const { data: company } = await db.from("companies").select("work_start,work_end,lunch_start,lunch_end,work_days").eq("id", m.company_id).single();
  if (!company) return NextResponse.json({ error: t("common.noPermission") }, { status: 403 });
  const started = Date.now();
  const tctx: ToolCtx = { companyId: m.company_id, role: m.role, today: kstToday(), nowMs: started, cal: calendarOf(company) };

  let result: SearchResult;
  if (!aiEnabled()) {
    result = await keywordSearch(tctx, question);
    result.notice = t("ai.notConnected");
  } else {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15_000);
    try {
      result = await aiSearch(tctx, question, abort.signal);
    } catch (e) {
      console.error("ai search failed", e instanceof Error ? e.message : e);
      result = await keywordSearch(tctx, question);
      result.notice = t("ai.unavailable");
    } finally {
      clearTimeout(timer);
    }
  }
  const latency = Date.now() - started;

  const { data: saved } = await db
    .from("ai_queries")
    .insert({
      company_id: m.company_id,
      question,
      tool_calls: result.toolCalls,
      answer: result.answer,
      row_count: result.table?.rows.length ?? 0,
      latency_ms: latency,
      model: result.model,
      mode: result.mode,
    })
    .select("id")
    .single();

  const { toolCalls, model, ...rest } = result;
  void toolCalls;
  void model;
  return NextResponse.json({ id: saved?.id ?? null, latencyMs: latency, ...rest, table: rest.table ? { ...rest.table, total: rest.table.rows.length } : null });
}
