import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { weekdayOf } from "@mes/core";
import { MAX_ROWS, TOOL_DEFS, runTool, type Cell, type Cond, type ToolCtx, type ToolOutput } from "@/lib/ai/tools";
import { getEquipmentBoard } from "@/lib/data/equipment";
import { listMolds } from "@/lib/data/molds";
import { cleanQuery } from "@/lib/data/orders";
import { t } from "@/lib/i18n";

/*
 * AI 검색 한 번 (PRD 9.1).
 * 1) Claude 가 도구와 조건을 고른다(질문당 도구 최대 3번) → 2) 코드가 미리 만든 조회 함수로 실행
 * 3) Claude 에게는 건수·상위 20줄만 보내 답 문장을 받는다 → 4) 전체 줄·조건·[화면에서 열기]는 코드가 만든 그대로 화면에
 * 키가 없거나 오류·15초 초과면 키워드 일반 검색으로 대신한다.
 */

export const DEFAULT_MODEL = "claude-haiku-5-5";
const DEADLINE_MS = 15_000;
const MAX_TOOL_CALLS = 3;

export type SearchMode = "ai" | "fallback" | "denied" | "clarify" | "error";
export interface SearchResult {
  mode: SearchMode;
  answer: string;
  conditions: Cond[];
  table: { columns: string[]; rows: Cell[][]; links: (string | null)[] } | null;
  openLink: string | null;
  clarify: { label: string; options: string[] } | null;
  notice: string | null;
  /** 기록용 */
  toolCalls: { name: string; input: unknown; rows: number }[];
  model: string | null;
}

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);
export const aiModel = () => process.env.AI_MODEL || DEFAULT_MODEL;

const STABLE_SYSTEM = `당신은 프레스 금형 공장 MES 의 검색 도우미입니다. 사용자의 한국어 질문을 읽고, 주어진 읽기 전용 조회 도구로 답을 찾습니다.

용어 사전:
- 금형번호 형식: DS-2612-003 (회사마다 앞 글자가 다를 수 있음). "OP10" 같은 OP = 공정번호.
- T/O = 트라이아웃(시험 타발). "T/O 2차" = tryout_round 2. T/O 지적 = 변경 유형 tryout_issue.
- EO = 설계변경(변경 유형 eo). 고객 요청 = customer_request. 불량 = defect.
- "N호기" = 이름에 'N호기'가 들어간 설비. 설비 이름을 그대로 도구에 넘기면 코드가 찾아 준다(여럿이면 코드가 사용자에게 되묻는다).
- 내작 = 회사 안에서 하는 공정, 외주 = 외주가공(발주 유형 outsourcing). 미입고 = 아직 다 안 들어온 발주(open=true).
- 지연 금형 = 신호등 빨강(late=true). 매출 = 공급가(부가세 제외). 미수금·수주잔고는 오늘 기준.
- 이번 주 = 월요일~일요일. 기간은 날짜를 계산하지 말고 period 낱말(today, yesterday, this_week …)로 넘긴다.
- 사람·회사 이름은 질문에 나온 그대로 넘긴다. 사용자가 후보를 골랐으면 질문 끝에 "(설비: MCT 3호기)"처럼 붙어 온다 — 그 이름을 그대로 쓴다.

규칙:
- 도구는 질문당 최대 3번. 대부분 1번이면 된다. 조건을 지어내지 말 것.
- 도구 결과에 없는 내용은 지어내지 않는다. 숫자는 결과에 있는 것만 쓴다. 금액은 "1,250만 원"처럼 읽기 쉽게.
- 답변은 한국어 2~3문장. 표는 화면에 따로 나오니 줄을 다시 나열하지 말고 핵심(건수·합계·가장 큰 것)만 말한다.
- 결과가 0건이면 그렇다고 말한다.
- 도구로 답할 수 없는 질문이면 도구를 부르지 말고, 할 수 없다고 한 문장으로 말한 뒤 이 검색으로 할 수 있는 비슷한 질문 3개를 제안한다.
- 데이터를 바꾸거나 추가해 달라는 요청은 할 수 없다고 답한다(이 검색은 보기 전용).`;

function dynamicSystem(ctx: ToolCtx) {
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  const workDays = ctx.cal.workDays.map((d) => days[d % 7]).join("·");
  return `오늘: ${ctx.today} (${days[weekdayOf(ctx.today)]}요일, 한국 시간). 회사 근무요일: ${workDays}, 근무 ${ctx.cal.workStart}~${ctx.cal.workEnd}. 사용자 역할: ${ctx.role}.`;
}

/** Claude 에게 보낼 도구 결과: 건수 + 상위 20줄 + 조건 + 합계 */
function forModel(out: ToolOutput) {
  return JSON.stringify({
    count: out.rows.length,
    truncatedAt: out.rows.length >= MAX_ROWS ? MAX_ROWS : undefined,
    conditions: out.conditions,
    columns: out.columns,
    rows: out.rows.slice(0, 20),
    facts: out.facts,
  });
}

const tableOf = (out: ToolOutput | null) => (out && out.columns.length ? { columns: out.columns, rows: out.rows, links: out.links ?? out.rows.map(() => null) } : null);

function base(mode: SearchMode, answer: string): SearchResult {
  return { mode, answer, conditions: [], table: null, openLink: null, clarify: null, notice: null, toolCalls: [], model: null };
}

/** AI 검색. 실패하면 던진다(부르는 쪽이 일반 검색으로 대신) */
export async function aiSearch(ctx: ToolCtx, question: string, signal: AbortSignal): Promise<SearchResult> {
  const client = new Anthropic({ timeout: DEADLINE_MS, maxRetries: 1 });
  const model = aiModel();
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  const calls: SearchResult["toolCalls"] = [];
  let last: ToolOutput | null = null;

  for (let round = 0; round <= MAX_TOOL_CALLS; round++) {
    const res = await client.messages.create(
      {
        model,
        max_tokens: 4096, // 답은 2~3문장 — 짧게 끊어 빠르게(PRD 평균 5초)
        system: [
          { type: "text", text: STABLE_SYSTEM, cache_control: { type: "ephemeral" } },
          { type: "text", text: dynamicSystem(ctx) },
        ],
        tools: TOOL_DEFS,
        tool_choice: calls.length >= MAX_TOOL_CALLS ? { type: "none" } : { type: "auto" },
        output_config: { effort: "low" },
        messages,
      },
      { signal },
    );
    if (res.stop_reason === "refusal") return { ...base("error", t("ai.refused")), toolCalls: calls, model };
    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || uses.length === 0) {
      const text = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return {
        mode: "ai",
        answer: text || t("ai.noAnswer"),
        conditions: last?.conditions ?? [],
        table: tableOf(last),
        openLink: last?.openLink ?? null,
        clarify: null,
        notice: null,
        toolCalls: calls,
        model,
      };
    }
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const u of uses) {
      if (calls.length >= MAX_TOOL_CALLS) {
        results.push({ type: "tool_result", tool_use_id: u.id, content: t("ai.tooManyCalls"), is_error: true });
        continue;
      }
      const out = await runTool(ctx, u.name, u.input);
      calls.push({ name: u.name, input: u.input, rows: out?.rows.length ?? 0 });
      if (!out) {
        results.push({ type: "tool_result", tool_use_id: u.id, content: "unknown tool", is_error: true });
        continue;
      }
      // 권한 없음·되묻기는 AI 에게 돌려보내지 않고 바로 화면에 (금액이 AI 에게도 가지 않게)
      if (out.denied) return { ...base("denied", t("ai.denied")), toolCalls: calls, model };
      if (out.clarify) return { ...base("clarify", t("ai.clarify")), clarify: out.clarify, conditions: out.conditions, toolCalls: calls, model };
      last = out;
      results.push({ type: "tool_result", tool_use_id: u.id, content: forModel(out) });
    }
    messages.push({ role: "user", content: results });
  }
  // 여기까지 오면 도구만 부르고 답을 못 씀 — 표는 보여 준다
  return { ...base("ai", t("ai.noAnswer")), conditions: last?.conditions ?? [], table: tableOf(last), openLink: last?.openLink ?? null, toolCalls: calls, model };
}

const PARTICLES = /(은|는|이|가|을|를|의|에|에서|도|만|좀|요|줘|해줘|보여줘|알려줘)$/;
const STOP = new Set(["지금", "오늘", "어제", "이번", "주", "달", "뭐", "어디", "얼마", "누가", "있어", "보여", "전부", "목록"]);

/** 키워드 일반 검색: 금형(번호·품명·OP) + 설비 이름 (PRD 9.3 '한계') */
export async function keywordSearch(ctx: ToolCtx, question: string): Promise<SearchResult> {
  const words = [
    ...new Set(
      cleanQuery(question)
        .split(/\s+/)
        .map((w) => w.replace(/[?!.]/g, "").replace(PARTICLES, ""))
        .filter((w) => w.length >= 2 && !STOP.has(w)),
    ),
  ].slice(0, 4);
  const rows: Cell[][] = [];
  const links: (string | null)[] = [];
  const seen = new Set<string>();
  const [board, ...moldLists] = await Promise.all([getEquipmentBoard(ctx.companyId, ctx.cal, ctx.nowMs), ...words.map((w) => listMolds(ctx.companyId, { q: w, view: "table" }, ctx.today))]);
  for (const list of moldLists)
    for (const m of list.slice(0, 20)) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      rows.push([t("ai.kind.mold"), m.mold_no, `${m.name} · ${t(`enums.moldStatus.${m.status}`)} · ${t("ai.col.due")} ${m.due_date ?? "-"}`]);
      links.push(`/molds/${m.id}`);
    }
  for (const c of board.cards)
    if (words.some((w) => c.name.toLowerCase().includes(w.toLowerCase()))) {
      rows.push([t("ai.kind.equipment"), c.name, t(`equipment.state.${c.state}`)]);
      links.push(`/equipment/${c.id}`);
    }
  return {
    ...base("fallback", rows.length ? t("ai.fallbackFound", { n: rows.length }) : t("ai.fallbackNone")),
    conditions: words.length ? [{ label: t("ai.cond.keyword"), value: words.join(", ") }] : [],
    table: rows.length ? { columns: [t("ai.col.kind"), t("ai.col.name"), t("ai.col.detail")], rows: rows.slice(0, 50), links: links.slice(0, 50) } : null,
    openLink: words.length ? `/molds?q=${encodeURIComponent(words[0])}` : null,
  };
}
