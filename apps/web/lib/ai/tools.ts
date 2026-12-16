import "server-only";
import { matchName, periodText, receivablesByCustomer, resolvePeriod, salesByCustomer, salesByOrder, type Period, type WorkCalendar } from "@mes/core";
import type Anthropic from "@anthropic-ai/sdk";
import { getChangesForAi, getDocumentsForAi } from "@/lib/ai/queries";
import { getCostDetail, listCosts } from "@/lib/data/costs";
import { getEquipmentBoard, getUtilization } from "@/lib/data/equipment";
import { listMolds } from "@/lib/data/molds";
import { getPartners } from "@/lib/data/partners";
import { listPurchaseOrders } from "@/lib/data/procurement";
import { getLogRefs } from "@/lib/data/refs";
import { getReport } from "@/lib/data/report";
import { getBacklog, listSales } from "@/lib/data/sales";
import { getTasks } from "@/lib/data/tasks";
import { getWorkLogs } from "@/lib/data/worklogs";
import { t } from "@/lib/i18n";
import { summaryLines } from "@/lib/report-summary";
import { CHANGE_TYPES, MOLD_STATUSES, type ChangeType, type Role } from "@/lib/types";

/*
 * AI 검색 읽기 전용 도구 (PRD 9.3). 모든 도구는 화면과 같은 조회 함수(lib/data/*)만 부른다 — 쓰기 경로 없음.
 * 사용자 세션(RLS)으로 읽고, 설비처럼 서비스 키를 쓰는 함수는 회사 id 를 꼭 넘긴다.
 * 조건 칩·[화면에서 열기] 주소·결과 표는 여기(코드)가 만든다. AI 는 도구와 조건만 고르고 문장만 쓴다.
 */

export type Cell = string | number | null;
export interface Cond {
  label: string;
  value: string;
}
export interface ToolOutput {
  columns: string[];
  rows: Cell[][];
  /** 줄마다 누르면 갈 화면 */
  links?: (string | null)[];
  conditions: Cond[];
  openLink: string | null;
  /** AI 에게 같이 주는 합계 등 */
  facts?: Record<string, unknown>;
  clarify?: { label: string; options: string[] };
  denied?: boolean;
}
export interface ToolCtx {
  companyId: string;
  role: Role;
  today: string;
  nowMs: number;
  cal: WorkCalendar;
}
type Input = Record<string, unknown>;
interface AiTool {
  def: Anthropic.Tool;
  /** 금액이 나오는 도구 — 작업자는 못 씀 */
  money?: boolean;
  run: (ctx: ToolCtx, input: Input) => Promise<ToolOutput>;
}

export const MAX_ROWS = 200;
const str = (i: Input, k: string) => (typeof i[k] === "string" && (i[k] as string).trim() ? (i[k] as string).trim().slice(0, 100) : undefined);
const bool = (i: Input, k: string) => (typeof i[k] === "boolean" ? (i[k] as boolean) : undefined);
const num = (i: Input, k: string) => (typeof i[k] === "number" && Number.isFinite(i[k]) ? (i[k] as number) : undefined);
const oneOf = <T extends string>(i: Input, k: string, list: readonly T[]) => (list.includes(i[k] as T) ? (i[k] as T) : undefined);
const hours = (min: number | null | undefined) => (min == null ? null : Math.round(min / 6) / 10);
const pct = (r: number | null | undefined) => (r == null ? null : Math.round(r * 1000) / 10);
const qs = (o: Record<string, string | undefined | false>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};
const C = (k: string) => t(`ai.col.${k}`);
const L = (k: string) => t(`ai.cond.${k}`);
const empty = (conditions: Cond[], openLink: string | null, columns: string[] = []): ToolOutput => ({ columns, rows: [], conditions, openLink });
const clarify = (label: string, options: string[], conditions: Cond[] = []): ToolOutput => ({ ...empty(conditions, null), clarify: { label, options } });

/** 기간 입력 (period 낱말 또는 from/to 날짜) — 모든 도구가 같은 모양 */
const PERIOD_PROPS = {
  period: {
    type: "string",
    enum: ["today", "yesterday", "this_week", "last_week", "next_week", "this_month", "last_month", "next_month", "this_quarter", "this_year", "last_year"],
    description: "Relative period. Weeks run Monday–Sunday. Prefer this over from/to.",
  },
  from: { type: "string", description: "Start date YYYY-MM-DD (only when no period word fits)" },
  to: { type: "string", description: "End date YYYY-MM-DD" },
} as const;
const periodCond = (label: string, p: Period | null): Cond[] => (p ? [{ label, value: periodText(p) }] : []);
const inP = (d: string | null | undefined, p: Period | null) => !p || (!!d && d >= p.from && d <= p.to);

const kstDate = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/* ───────────── 금형 ───────────── */
const MOLD_FILTERS = ["open", "all", ...MOLD_STATUSES.filter((s) => s !== "cancelled")] as const;

const find_molds: AiTool = {
  def: {
    name: "find_molds",
    description:
      "Find molds (금형). Returns mold number, name, customer, due date, expected finish, progress %, signal (red = delayed), status. Use late=true for delayed molds (signal red).",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: [...MOLD_FILTERS], description: "open = not finished/delivered (default)" },
        customer: { type: "string", description: "Customer name or part of it" },
        due_period: PERIOD_PROPS.period,
        due_from: PERIOD_PROPS.from,
        due_to: PERIOD_PROPS.to,
        late: { type: "boolean", description: "Only delayed molds (signal red)" },
        signal: { type: "string", enum: ["red", "yellow", "green"] },
        manager: { type: "string", description: "Manager (담당자) name" },
        keyword: { type: "string", description: "Mold number, OP number or name" },
        sort: { type: "string", enum: ["due", "progress"] },
      },
    },
  },
  async run(ctx, i) {
    const status = oneOf(i, "status", MOLD_FILTERS) ?? "open";
    const due = resolvePeriod({ period: i.due_period, from: i.due_from, to: i.due_to }, ctx.today);
    const keyword = str(i, "keyword");
    const late = bool(i, "late") === true;
    const signal = oneOf(i, "signal", ["red", "yellow", "green"] as const);
    const conds: Cond[] = [];
    let customerId: string | undefined;
    let customerName: string | undefined;
    const cq = str(i, "customer");
    if (cq) {
      const m = matchName(cq, await getPartners(ctx.companyId, { customersOnly: true }));
      if (m.kind === "many") return clarify(L("customer"), m.items.map((x) => x.name));
      if (m.kind === "none") return empty([{ label: L("customer"), value: cq }], null);
      customerId = m.item.id;
      customerName = m.item.name;
      conds.push({ label: L("customer"), value: m.item.name });
    }
    const specific = status !== "open" && status !== "all" ? status : undefined;
    let rows = await listMolds(
      ctx.companyId,
      { status: specific, q: keyword, late, signal, customer: customerId, dueFrom: due?.from, dueTo: due?.to, view: "table" },
      ctx.today,
    );
    if (status === "open") rows = rows.filter((r) => r.status !== "done" && r.status !== "delivered");
    const mq = str(i, "manager");
    if (mq) {
      const names = [...new Set(rows.map((r) => r.managerName).filter((n): n is string => !!n))].map((name) => ({ name }));
      const m = matchName(mq, names);
      if (m.kind === "many") return clarify(L("manager"), m.items.map((x) => x.name));
      rows = m.kind === "one" ? rows.filter((r) => r.managerName === m.item.name) : [];
      conds.push({ label: L("manager"), value: m.kind === "one" ? m.item.name : mq });
    }
    if (str(i, "sort") === "progress") rows = [...rows].sort((a, b) => a.progress_pct - b.progress_pct);
    conds.unshift({ label: L("status"), value: status === "open" ? L("open") : status === "all" ? L("all") : t(`enums.moldStatus.${status}`) });
    conds.push(...periodCond(L("due"), due));
    if (late) conds.push({ label: L("signal"), value: t("enums.signal.red") });
    if (signal) conds.push({ label: L("signal"), value: t(`enums.signal.${signal}`) });
    if (keyword) conds.push({ label: L("keyword"), value: keyword });
    rows = rows.slice(0, MAX_ROWS);
    return {
      columns: [C("moldNo"), C("moldName"), C("customer"), C("due"), C("expected"), C("progress"), C("signal"), C("status")],
      rows: rows.map((r) => [r.mold_no, r.name, r.order?.customer ?? null, r.due_date, r.expected_finish, Math.round(r.progress_pct), t(`enums.signal.${r.signal ?? "none"}`), t(`enums.moldStatus.${r.status}`)]),
      links: rows.map((r) => `/molds/${r.id}`),
      conditions: conds,
      openLink: `/molds${qs({ status: specific, q: keyword, late: late && "1", signal, customer: customerId, due_from: due?.from, due_to: due?.to })}`,
      facts: { customer: customerName },
    };
  },
};

/** 금형번호·키워드로 금형 하나 고르기 (여럿이면 되묻기) */
async function pickMold(ctx: ToolCtx, q: string) {
  const rows = await listMolds(ctx.companyId, { q, view: "table" }, ctx.today);
  const exact = rows.filter((r) => r.mold_no.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return { mold: exact[0] };
  if (rows.length === 1) return { mold: rows[0] };
  if (rows.length === 0) return { none: true as const };
  return { many: rows.slice(0, 6).map((r) => r.mold_no) };
}

const get_mold_detail: AiTool = {
  def: {
    name: "get_mold_detail",
    description:
      "One mold's progress: process steps (status, planned vs actual hours), progress %, expected finish, due date, recent changes, and (if permitted) cost summary. Use for '어디까지 됐어?'.",
    input_schema: { type: "object", properties: { mold: { type: "string", description: "Mold number (e.g. DS-2612-003) or keyword" } }, required: ["mold"] },
  },
  async run(ctx, i) {
    const q = str(i, "mold") ?? "";
    const p = await pickMold(ctx, q);
    if ("many" in p && p.many) return clarify(L("mold"), p.many);
    if (!("mold" in p) || !p.mold) return empty([{ label: L("mold"), value: q }], null);
    const m = p.mold;
    const [tasks, changes] = await Promise.all([getTasks(m.id), getChangesForAi(ctx.companyId, { moldId: m.id })]);
    const facts: Record<string, unknown> = {
      moldNo: m.mold_no,
      name: m.name,
      status: t(`enums.moldStatus.${m.status}`),
      progressPct: Math.round(m.progress_pct),
      dueDate: m.due_date,
      expectedFinish: m.expected_finish,
      signal: t(`enums.signal.${m.signal ?? "none"}`),
      working: tasks.filter((x) => x.status === "in_progress").map((x) => x.processName),
      recentChanges: changes.slice(0, 3).map((c) => `${c.requested_on} ${t(`enums.changeType.${c.type}`)} ${c.title}`),
    };
    if (ctx.role !== "worker") {
      const cost = await getCostDetail(ctx.companyId, m.id, ctx.today);
      if (cost) facts.cost = { contract: cost.cost.contract, totalCost: cost.cost.total, forecast: cost.cost.forecast, ratioPct: pct(cost.cost.ratio) };
    }
    return {
      columns: [C("seq"), C("process"), C("taskStatus"), C("plannedH"), C("actualH"), C("plannedEnd")],
      rows: tasks.map((x) => [x.seq, x.processName, t(`enums.taskStatus.${x.status}`), hours(x.planned_minutes), hours(x.actual_minutes), x.planned_end ? kstDate(x.planned_end) : null]),
      conditions: [{ label: L("mold"), value: m.mold_no }],
      openLink: `/molds/${m.id}?tab=process`,
      facts,
    };
  },
};

/* ───────────── 작업일보 ───────────── */
const find_work_logs: AiTool = {
  def: {
    name: "find_work_logs",
    description: "Work logs (작업일보): who worked on which equipment/mold/process and for how long. Returns rows and total hours. Default period: today.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        worker: { type: "string", description: "Worker name" },
        equipment: { type: "string", description: "Equipment name; '3호기' matches names containing it" },
        mold: { type: "string", description: "Mold number or keyword" },
        process: { type: "string", description: "Process name (e.g. MCT, 조립)" },
        result: { type: "string", enum: ["done", "partial", "defect"] },
      },
    },
  },
  async run(ctx, i) {
    const p = resolvePeriod(i, ctx.today) ?? { from: ctx.today, to: ctx.today };
    const conds: Cond[] = periodCond(L("period"), p);
    const refs = await getLogRefs(ctx.companyId);
    let workerId: string | undefined;
    let equipmentId: string | undefined;
    const wq = str(i, "worker");
    if (wq) {
      const m = matchName(wq, refs.workers);
      if (m.kind === "many") return clarify(L("worker"), m.items.map((x) => x.name), conds);
      if (m.kind === "none") return empty([...conds, { label: L("worker"), value: wq }], null);
      workerId = m.item.id;
      conds.push({ label: L("worker"), value: m.item.name });
    }
    const eq = str(i, "equipment");
    if (eq) {
      const m = matchName(eq, refs.equipment);
      if (m.kind === "many") return clarify(L("equipment"), m.items.map((x) => x.name), conds);
      if (m.kind === "none") return empty([...conds, { label: L("equipment"), value: eq }], null);
      equipmentId = m.item.id;
      conds.push({ label: L("equipment"), value: m.item.name });
    }
    let rows = await getWorkLogs(ctx.companyId, { from: p.from, to: p.to, workerId }, ctx.cal.workEnd);
    if (workerId) rows = rows.filter((r) => r.workerId === workerId);
    if (equipmentId) rows = rows.filter((r) => r.equipmentId === equipmentId);
    const mq = str(i, "mold");
    if (mq) {
      rows = rows.filter((r) => r.moldNo.toLowerCase().includes(mq.toLowerCase()));
      conds.push({ label: L("mold"), value: mq });
    }
    const pq = str(i, "process");
    if (pq) {
      rows = rows.filter((r) => r.processName.toLowerCase().includes(pq.toLowerCase()));
      conds.push({ label: L("process"), value: pq });
    }
    const result = oneOf(i, "result", ["done", "partial", "defect"] as const);
    if (result) {
      rows = rows.filter((r) => r.result === result);
      conds.push({ label: L("result"), value: t(`shop.finish.results.${result}`) });
    }
    rows = rows.slice(0, MAX_ROWS);
    const totalMin = rows.reduce((s, r) => s + (r.workMinutes ?? 0), 0);
    const byWorker = new Map<string, number>();
    for (const r of rows) byWorker.set(r.workerName, (byWorker.get(r.workerName) ?? 0) + (r.workMinutes ?? 0));
    const view = equipmentId ? "equipment" : mq ? "mold" : "worker";
    return {
      columns: [C("date"), C("worker"), C("equipment"), C("moldNo"), C("process"), C("hours"), C("result")],
      rows: rows.map((r) => [kstDate(r.startedAt), r.workerName, r.equipmentName, r.moldNo, r.processName, hours(r.workMinutes), r.result ? t(`shop.finish.results.${r.result}`) : t("ai.working")]),
      links: rows.map((r) => `/molds/${r.moldId}?tab=work`),
      conditions: conds,
      openLink: `/work-logs${qs({ date: p.from === p.to ? p.from : p.to, view })}`,
      facts: { count: rows.length, totalHours: hours(totalMin), hoursByWorker: Object.fromEntries([...byWorker].map(([k, v]) => [k, hours(v)])) },
    };
  },
};

/* ───────────── 설비 ───────────── */
const get_equipment_status: AiTool = {
  def: {
    name: "get_equipment_status",
    description:
      "Equipment (설비) status. For today: current state (running/idle/stopped/off), stop reason, current job, today's utilization. For another period: utilization % over that period. Use sort=util_asc for 'lowest utilization'.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        equipment: { type: "string", description: "Equipment name; '3호기' matches names containing it" },
        state: { type: "string", enum: ["running", "idle", "stopped", "off"], description: "Only for today" },
        sort: { type: "string", enum: ["util_asc", "util_desc"] },
      },
    },
  },
  async run(ctx, i) {
    const p = resolvePeriod(i, ctx.today) ?? { from: ctx.today, to: ctx.today };
    const isToday = p.from === ctx.today && p.to === ctx.today;
    const conds: Cond[] = periodCond(L("period"), p);
    const board = await getEquipmentBoard(ctx.companyId, ctx.cal, ctx.nowMs);
    let cards = board.cards;
    const eq = str(i, "equipment");
    if (eq) {
      const m = matchName(eq, cards);
      if (m.kind === "many") return clarify(L("equipment"), m.items.map((x) => x.name), conds);
      cards = m.kind === "one" ? [m.item] : [];
      conds.push({ label: L("equipment"), value: m.kind === "one" ? m.item.name : eq });
    }
    const util = new Map<string, number | null>();
    if (isToday) for (const c of cards) util.set(c.id, c.utilization);
    else {
      const u = await getUtilization(ctx.companyId, ctx.cal, p.from, p.to, ctx.nowMs);
      for (const r of u.rows) util.set(r.id, r.pct);
    }
    const state = oneOf(i, "state", ["running", "idle", "stopped", "off"] as const);
    if (state) {
      cards = cards.filter((c) => c.state === state);
      conds.push({ label: L("state"), value: t(`equipment.state.${state}`) });
    }
    const sort = oneOf(i, "sort", ["util_asc", "util_desc"] as const);
    if (sort) {
      const v = (id: string) => util.get(id) ?? (sort === "util_asc" ? Infinity : -Infinity);
      cards = [...cards].sort((a, b) => (sort === "util_asc" ? v(a.id) - v(b.id) : v(b.id) - v(a.id)));
      conds.push({ label: L("sort"), value: L(sort) });
    }
    return {
      columns: [C("equipment"), C("state"), C("utilization"), C("stopReason"), C("currentJob")],
      rows: cards.map((c) => [
        c.name,
        t(`equipment.state.${c.state}`),
        util.get(c.id) ?? null,
        c.stopReason,
        c.jobs.map((j) => `${j.workerName} ${j.moldNo} ${j.processName}`).join(", ") || null,
      ]),
      links: cards.map((c) => `/equipment/${c.id}`),
      conditions: conds,
      openLink: cards.length === 1 ? `/equipment/${cards[0].id}` : "/equipment",
      facts: { utilizationIs: isToday ? "today so far" : "period", stateIsNow: true },
    };
  },
};

/* ───────────── 발주 ───────────── */
const find_purchase_orders: AiTool = {
  money: true,
  def: {
    name: "find_purchase_orders",
    description: "Purchase orders (발주): material/standard parts or outsourcing (외주가공). Filters: supplier, overdue (due date passed and not fully received), open (not fully received), mold, order-date period.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        type: { type: "string", enum: ["material", "outsourcing"], description: "material includes standard parts" },
        supplier: { type: "string" },
        overdue: { type: "boolean" },
        open: { type: "boolean", description: "Only not fully received" },
        mold: { type: "string" },
      },
    },
  },
  async run(ctx, i) {
    const type = oneOf(i, "type", ["material", "outsourcing"] as const);
    const p = resolvePeriod(i, ctx.today);
    const conds: Cond[] = [];
    if (type) conds.push({ label: L("poType"), value: t(`enums.poType.${type}`) });
    const tabs = type ? [type] : (["material", "outsourcing"] as const);
    let rows = (await Promise.all(tabs.map((tab) => listPurchaseOrders(ctx.companyId, { tab, open: false })))).flat();
    rows = rows.filter((r) => r.status !== "cancelled");
    const sq = str(i, "supplier");
    if (sq) {
      const names = [...new Set(rows.map((r) => r.supplier))].map((name) => ({ name }));
      const m = matchName(sq, names);
      if (m.kind === "many") return clarify(L("supplier"), m.items.map((x) => x.name), conds);
      rows = m.kind === "one" ? rows.filter((r) => r.supplier === m.item.name) : [];
      conds.push({ label: L("supplier"), value: m.kind === "one" ? m.item.name : sq });
    }
    const openOnly = bool(i, "open") === true;
    const overdue = bool(i, "overdue") === true;
    const notDone = (s: string) => s !== "received" && s !== "cancelled";
    if (openOnly) {
      rows = rows.filter((r) => notDone(r.status));
      conds.push({ label: L("receive"), value: L("notReceived") });
    }
    if (overdue) {
      rows = rows.filter((r) => notDone(r.status) && !!r.due_date && r.due_date < ctx.today);
      conds.push({ label: L("due"), value: L("overdue") });
    }
    const mq = str(i, "mold");
    if (mq) {
      rows = rows.filter((r) => (r.moldNo ?? "").toLowerCase().includes(mq.toLowerCase()));
      conds.push({ label: L("mold"), value: mq });
    }
    rows = rows.filter((r) => inP(r.order_date, p));
    conds.push(...periodCond(L("orderDate"), p));
    rows = rows.slice(0, MAX_ROWS);
    return {
      columns: [C("poNo"), C("poType"), C("supplier"), C("moldNo"), C("orderDate"), C("due"), C("poStatus"), C("supply")],
      rows: rows.map((r) => [r.po_no, t(`enums.poType.${r.type}`), r.supplier, r.moldNo, r.order_date, r.due_date, t(`enums.poStatus.${r.status}`), r.supply_amount]),
      links: rows.map((r) => `/procurement/${r.id}`),
      conditions: conds,
      openLink: `/procurement${qs({ tab: type === "outsourcing" ? "outsourcing" : undefined, all: !(openOnly || overdue) && "1", q: sq ?? mq })}`,
      facts: { totalSupply: rows.reduce((s, r) => s + r.supply_amount, 0) },
    };
  },
};

/* ───────────── 변경·불량 ───────────── */
const find_changes: AiTool = {
  def: {
    name: "find_changes",
    description:
      "Change records (변경이력): EO, customer requests, defects (불량), tryout issues (T/O 지적). Filters: type, mold, billable/billed, status, requested period, keyword, min tryout round. group_by=mold or process to count per mold/process.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        type: { type: "string", enum: [...CHANGE_TYPES] },
        mold: { type: "string" },
        billable: { type: "boolean", description: "Charge to customer (청구 대상)" },
        billed: { type: "boolean", description: "Already billed (청구함)" },
        status: { type: "string", enum: ["open", "in_progress", "done"] },
        keyword: { type: "string" },
        min_round: { type: "integer", description: "Tryout round at least N (T/O N차 이상)" },
        group_by: { type: "string", enum: ["mold", "process"] },
      },
    },
  },
  async run(ctx, i) {
    const type = oneOf(i, "type", CHANGE_TYPES) as ChangeType | undefined;
    const status = oneOf(i, "status", ["open", "in_progress", "done"] as const);
    const p = resolvePeriod(i, ctx.today);
    const conds: Cond[] = [];
    if (type) conds.push({ label: L("changeType"), value: t(`enums.changeType.${type}`) });
    if (status) conds.push({ label: L("status"), value: t(`enums.changeStatus.${status}`) });
    conds.push(...periodCond(L("requested"), p));
    let rows = await getChangesForAi(ctx.companyId, { type, status, from: p?.from, to: p?.to, q: str(i, "keyword") ?? str(i, "mold") });
    const billable = bool(i, "billable");
    const billed = bool(i, "billed");
    if (billable !== undefined) {
      rows = rows.filter((r) => r.billable === billable);
      conds.push({ label: L("billable"), value: billable ? L("yes") : L("no") });
    }
    if (billed !== undefined) {
      rows = rows.filter((r) => r.billed === billed);
      conds.push({ label: L("billed"), value: billed ? L("yes") : L("no") });
    }
    const minRound = num(i, "min_round");
    if (minRound) {
      rows = rows.filter((r) => (r.tryout_round ?? 0) >= minRound);
      conds.push({ label: L("round"), value: t("ai.roundAtLeast", { n: minRound }) });
    }
    if (str(i, "keyword") ?? str(i, "mold")) conds.push({ label: L("keyword"), value: (str(i, "keyword") ?? str(i, "mold"))! });
    rows = rows.slice(0, MAX_ROWS);
    const openLink = `/changes${qs({ type, status, from: p?.from, to: p?.to, q: str(i, "keyword") ?? str(i, "mold"), bill: billable && billed === false ? "unbilled" : billable ? "billable" : undefined })}`;
    const groupBy = oneOf(i, "group_by", ["mold", "process"] as const);
    if (groupBy) {
      const g = new Map<string, { n: number; round: number; id: string }>();
      for (const r of rows) {
        const k = groupBy === "mold" ? r.moldNo : (r.processName ?? t("ai.noProcess"));
        const cur = g.get(k) ?? { n: 0, round: 0, id: r.moldId };
        cur.n++;
        cur.round = Math.max(cur.round, r.tryout_round ?? 0);
        g.set(k, cur);
      }
      const list = [...g].sort((a, b) => b[1].n - a[1].n);
      conds.push({ label: L("groupBy"), value: L(groupBy) });
      return {
        columns: groupBy === "mold" ? [C("moldNo"), C("count"), C("maxRound")] : [C("process"), C("count")],
        rows: list.map(([k, v]) => (groupBy === "mold" ? [k, v.n, v.round || null] : [k, v.n])),
        links: list.map(([, v]) => (groupBy === "mold" ? `/molds/${v.id}?tab=changes` : null)),
        conditions: conds,
        openLink,
        facts: { groups: list.length, changes: rows.length },
      };
    }
    const money = ctx.role !== "worker";
    return {
      columns: [C("changeNo"), C("requested"), C("moldNo"), C("changeType"), C("title"), C("round"), C("status"), C("extraH"), ...(money ? [C("extraCost"), C("billAmount"), C("billed")] : [])],
      rows: rows.map((r) => [
        r.change_no,
        r.requested_on,
        r.moldNo,
        t(`enums.changeType.${r.type}`),
        r.title,
        r.tryout_round,
        t(`enums.changeStatus.${r.status}`),
        hours(r.actualMinutes),
        ...(money ? [r.actualCost, r.bill_amount, r.billable ? (r.billed ? L("yes") : L("no")) : null] : []),
      ]),
      links: rows.map((r) => `/changes/${r.id}`),
      conditions: conds,
      openLink,
      facts: money ? { count: rows.length, totalExtraCost: rows.reduce((s, r) => s + r.actualCost, 0), totalBillAmount: rows.reduce((s, r) => s + (r.bill_amount ?? 0), 0) } : { count: rows.length },
    };
  },
};

/* ───────────── 원가 ───────────── */
const get_cost_summary: AiTool = {
  money: true,
  def: {
    name: "get_cost_summary",
    description:
      "Mold cost and profit (원가·손익): contract, total cost so far, forecast final cost, profit, cost ratio. Filters: mold, status, order-date period, min cost ratio (0.9 = 90%), loss only. Sort by ratio or profit.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        mold: { type: "string" },
        status: { type: "string", enum: ["open", "done", "all"], description: "open = in progress, done = finished/delivered. Default all" },
        min_ratio: { type: "number", description: "Cost ratio at least this (0.9 = 90%)" },
        loss_only: { type: "boolean", description: "Only molds with negative profit (contract − forecast)" },
        sort: { type: "string", enum: ["ratio_desc", "profit_asc", "profit_desc"] },
      },
    },
  },
  async run(ctx, i) {
    const status = oneOf(i, "status", ["open", "done", "all"] as const) ?? "all";
    const p = resolvePeriod(i, ctx.today);
    const mold = str(i, "mold");
    let rows = await listCosts(ctx.companyId, { status, q: mold, from: p?.from, to: p?.to }, ctx.today);
    const conds: Cond[] = [{ label: L("status"), value: L(`cost_${status}`) }, ...periodCond(L("orderDate"), p)];
    if (mold) conds.push({ label: L("mold"), value: mold });
    const minRatio = num(i, "min_ratio");
    if (minRatio != null) {
      const r = minRatio > 2 ? minRatio / 100 : minRatio; // 90 이라고 보내도 90%
      rows = rows.filter((x) => x.ratio != null && x.ratio >= r);
      conds.push({ label: L("ratio"), value: t("ai.atLeastPct", { n: Math.round(r * 100) }) });
    }
    const profitOf = (x: (typeof rows)[number]) => x.contract - x.forecast;
    if (bool(i, "loss_only")) {
      rows = rows.filter((x) => profitOf(x) < 0);
      conds.push({ label: L("profit"), value: L("loss") });
    }
    const sort = oneOf(i, "sort", ["ratio_desc", "profit_asc", "profit_desc"] as const);
    if (sort === "ratio_desc") rows = [...rows].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
    if (sort === "profit_asc") rows = [...rows].sort((a, b) => profitOf(a) - profitOf(b));
    if (sort === "profit_desc") rows = [...rows].sort((a, b) => profitOf(b) - profitOf(a));
    rows = rows.slice(0, MAX_ROWS);
    return {
      columns: [C("moldNo"), C("moldName"), C("customer"), C("contract"), C("totalCost"), C("forecast"), C("profit"), C("ratio")],
      rows: rows.map((x) => [x.moldNo, x.moldName, x.customer, x.contract, x.total, x.forecast, profitOf(x), pct(x.ratio)]),
      links: rows.map((x) => `/costs/${x.moldId}`),
      conditions: conds,
      openLink: `/costs${qs({ status, q: mold, from: p?.from, to: p?.to })}`,
      facts: { profitMeans: "contract − forecast final cost" },
    };
  },
};

/* ───────────── 매출 ───────────── */
const get_sales_summary: AiTool = {
  money: true,
  def: {
    name: "get_sales_summary",
    description:
      "Sales (매출, supply amount excl. VAT), receivables (미수금, as of today) and order backlog (수주잔고). focus=sales (default, period default this month) | receivables | backlog. group_by month/customer for sales.",
    input_schema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        customer: { type: "string", description: "Customer name or part of it (e.g. 현대)" },
        focus: { type: "string", enum: ["sales", "receivables", "backlog"] },
        group_by: { type: "string", enum: ["month", "customer"] },
      },
    },
  },
  async run(ctx, i) {
    const focus = oneOf(i, "focus", ["sales", "receivables", "backlog"] as const) ?? "sales";
    const all = await listSales(ctx.companyId);
    const conds: Cond[] = [];
    let customerId: string | undefined;
    let customerName: string | undefined;
    const cq = str(i, "customer");
    if (cq) {
      const m = matchName(cq, await getPartners(ctx.companyId, { customersOnly: true }));
      if (m.kind === "many") return clarify(L("customer"), m.items.map((x) => x.name));
      if (m.kind === "none") return empty([{ label: L("customer"), value: cq }], null);
      customerId = m.item.id;
      customerName = m.item.name;
      conds.push({ label: L("customer"), value: m.item.name });
    }
    const mine = customerId ? all.filter((s) => s.customerId === customerId) : all;
    if (focus === "receivables") {
      const rec = receivablesByCustomer(mine, ctx.today).filter((r) => r.balance > 0);
      const names = new Map(all.map((s) => [s.customerId, s.customerName]));
      conds.push({ label: L("basis"), value: L("asOfToday") });
      return {
        columns: [C("customer"), C("receivable"), C("oldestDays")],
        rows: rec.map((r) => [names.get(r.customerId) ?? "", r.balance, r.oldestDays]),
        conditions: [{ label: L("focus"), value: L("receivables") }, ...conds],
        openLink: `/sales${qs({ tab: "receivables" })}`,
        facts: { totalReceivable: rec.reduce((s, r) => s + r.balance, 0) },
      };
    }
    if (focus === "backlog") {
      let rows = await getBacklog(ctx.companyId, salesByOrder(all));
      if (customerName) rows = rows.filter((r) => r.customerName === customerName);
      return {
        columns: [C("orderNo"), C("customer"), C("partName"), C("due"), C("orderAmount"), C("sales"), C("backlog")],
        rows: rows.map((r) => [r.orderNo, r.customerName, r.partName, r.dueDate, r.amount, r.supply, r.backlog]),
        links: rows.map((r) => `/orders/${r.id}`),
        conditions: [{ label: L("focus"), value: L("backlog") }, ...conds],
        openLink: `/sales${qs({ tab: "backlog" })}`,
        facts: { totalBacklog: rows.reduce((s, r) => s + r.backlog, 0) },
      };
    }
    const p = resolvePeriod(i, ctx.today) ?? resolvePeriod({ period: "this_month" }, ctx.today)!;
    const inPeriod = mine.filter((s) => s.status === "normal" && inP(s.salesDate, p));
    const total = inPeriod.reduce((s, x) => s + x.supply, 0);
    conds.unshift(...periodCond(L("salesDate"), p));
    const groupBy = oneOf(i, "group_by", ["month", "customer"] as const);
    const link = (tab: string) => `/sales${qs({ tab, from: p.from, to: p.to, customer: customerId })}`;
    if (groupBy === "customer") {
      const names = new Map(all.map((s) => [s.customerId, s.customerName]));
      const g = salesByCustomer(inPeriod);
      return {
        columns: [C("customer"), C("sales"), C("share")],
        rows: g.map((c) => [names.get(c.customerId) ?? "", c.supply, pct(c.share)]),
        conditions: [...conds, { label: L("groupBy"), value: L("customer") }],
        openLink: link("customers"),
        facts: { totalSales: total },
      };
    }
    if (groupBy === "month") {
      const by = new Map<string, number>();
      for (const s of inPeriod) by.set(s.salesDate.slice(0, 7), (by.get(s.salesDate.slice(0, 7)) ?? 0) + s.supply);
      const months = [...by].sort((a, b) => a[0].localeCompare(b[0]));
      return {
        columns: [C("month"), C("sales")],
        rows: months.map(([m, v]) => [m, v]),
        conditions: [...conds, { label: L("groupBy"), value: L("month") }],
        openLink: link("monthly"),
        facts: { totalSales: total },
      };
    }
    const rows = inPeriod.slice(0, MAX_ROWS);
    return {
      columns: [C("salesDate"), C("orderNo"), C("customer"), C("partName"), C("supply"), C("outstanding")],
      rows: rows.map((s) => [s.salesDate, s.orderNo, s.customerName, s.partName, s.supply, s.outstanding]),
      links: rows.map((s) => `/orders/${s.orderId}`),
      conditions: conds,
      openLink: link("ledger"),
      facts: { totalSales: total, count: inPeriod.length, salesMeans: "supply amount excluding VAT" },
    };
  },
};

/* ───────────── 도면·문서 ───────────── */
const search_documents: AiTool = {
  def: {
    name: "search_documents",
    description: "Drawings and documents (도면·문서) attached to molds: file name, latest revision, upload date. Filter by mold and/or keyword in file name.",
    input_schema: { type: "object", properties: { mold: { type: "string" }, keyword: { type: "string" } } },
  },
  async run(ctx, i) {
    const mold = str(i, "mold");
    const keyword = str(i, "keyword");
    const conds: Cond[] = [];
    let moldIds: string[] | undefined;
    if (mold) {
      const p = await pickMold(ctx, mold);
      if ("many" in p && p.many) return clarify(L("mold"), p.many);
      if (!("mold" in p) || !p.mold) return empty([{ label: L("mold"), value: mold }], null);
      moldIds = [p.mold.id];
      conds.push({ label: L("mold"), value: p.mold.mold_no });
    }
    if (keyword) conds.push({ label: L("keyword"), value: keyword });
    conds.push({ label: L("revision"), value: L("latestOnly") });
    const rows = await getDocumentsForAi(ctx.companyId, { moldIds, keyword });
    return {
      columns: [C("moldNo"), C("fileName"), C("revision"), C("uploaded")],
      rows: rows.map((d) => [d.moldNo, d.fileName, d.revision, kstDate(d.createdAt)]),
      links: rows.map((d) => (d.moldId ? `/molds/${d.moldId}?tab=docs` : null)),
      conditions: conds,
      openLink: moldIds ? `/molds/${moldIds[0]}?tab=docs` : null,
    };
  },
};

/* ───────────── 경영 KPI ───────────── */
const KPI_KIND: Record<string, "month" | "last_month" | "quarter" | "year"> = { this_month: "month", last_month: "last_month", this_quarter: "quarter", this_year: "year" };
const get_kpis: AiTool = {
  money: true,
  def: {
    name: "get_kpis",
    description:
      "Executive report KPIs (경영자 리포트): sales, orders, backlog, receivables, in-progress/late molds, on-time delivery rate, average equipment utilization, average cost ratio, with change vs previous period and year ago, plus a rule-based summary. Use for '요약해줘'. Default this month.",
    input_schema: { type: "object", properties: { ...PERIOD_PROPS } },
  },
  async run(ctx, i) {
    const word = typeof i.period === "string" ? KPI_KIND[i.period] : undefined;
    const p = resolvePeriod(i, ctx.today);
    const kind = word ?? (p ? "custom" : "month");
    const r = await getReport(ctx.companyId, ctx.cal, kind, ctx.today, kind === "custom" ? { from: p!.from, to: p!.to } : {}, ctx.nowMs);
    const k = r.kpi;
    const row = (name: string, v: Cell, a?: number | null, b?: number | null): Cell[] => [name, v, pct(a), pct(b)];
    return {
      columns: [C("kpi"), C("value"), C("vsPrev"), C("vsYoy")],
      rows: [
        row(t("report.kpi.sales"), k.sales.cur, k.sales.vsPrev, k.sales.vsYoy),
        row(t("report.kpi.orders"), k.orders.cur, k.orders.vsPrev, k.orders.vsYoy),
        row(t("report.kpi.backlog"), k.backlog),
        row(t("report.kpi.receivable"), k.receivable),
        row(t("report.kpi.molds"), `${k.inProgress} / ${k.late.length}`),
        row(`${t("report.kpi.delivery")} (%)`, pct(k.delivery.cur), k.delivery.vsPrev, k.delivery.vsYoy),
        row(`${t("report.kpi.util")} (%)`, k.utilization.cur, k.utilization.vsPrev, k.utilization.vsYoy),
        row(`${t("report.kpi.costRatio")} (%)`, pct(k.costRatio.cur), k.costRatio.vsPrev, k.costRatio.vsYoy),
      ],
      conditions: periodCond(L("period"), r.period),
      openLink: `/report${qs({ period: kind, from: kind === "custom" ? r.period.from : undefined, to: kind === "custom" ? r.period.to : undefined })}`,
      facts: { summary: summaryLines(r), lateMolds: k.late.map((m) => m.moldNo), percentColumnsAreChangeRates: true },
    };
  },
};

export const AI_TOOLS: AiTool[] = [
  find_molds,
  get_mold_detail,
  find_work_logs,
  get_equipment_status,
  find_purchase_orders,
  find_changes,
  get_cost_summary,
  get_sales_summary,
  search_documents,
  get_kpis,
];
export const TOOL_DEFS: Anthropic.Tool[] = AI_TOOLS.map((x) => x.def);

/** 도구 실행. 작업자가 금액 도구를 부르면 실행하지 않고 denied (PRD 9.4 #20) */
export async function runTool(ctx: ToolCtx, name: string, input: unknown): Promise<ToolOutput | null> {
  const tool = AI_TOOLS.find((x) => x.def.name === name);
  if (!tool) return null;
  if (tool.money && ctx.role === "worker") return { ...empty([], null), denied: true };
  return tool.run(ctx, input && typeof input === "object" ? (input as Input) : {});
}
