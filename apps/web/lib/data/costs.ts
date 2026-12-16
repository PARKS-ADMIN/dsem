import "server-only";
import { laborCost, moldCost, pickRate, poCounts, type CostAdjustment, type CostCategory, type CostLog, type CostPoItem, type CostTask, type LaborRate, type MoldCost } from "@mes/core";
import { getLaborRates } from "@/lib/data/changes";
import { createClient } from "@/lib/supabase/server";
import type { MoldStatus, PoStatus, PoType, TaskStatus } from "@/lib/types";

/*
 * 원가 S70·S71 데이터. 원가는 저장하지 않고 작업일보·발주·기타 비용·임률로 매번 계산한다 (PRD 10.4, D-053).
 * 작업자는 못 본다 — 발주·임률·기타 비용·금액 표가 모두 RLS 로 막혀 있다.
 */

const kstDate = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

/** uuid 가 많아도 주소가 너무 길지 않게 나눠서 조회 */
async function inChunks<T>(ids: string[], load: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await load(ids.slice(i, i + 100))));
  return out;
}

type LogRaw = {
  id: string;
  mold_id: string;
  work_minutes: number | null;
  started_at: string;
  equipment_id: string | null;
  task: { process_id: string; process: { name: string } | null } | null;
  worker: { name: string } | null;
  equipment: { name: string } | null;
};
type PoRaw = {
  id: string;
  po_no: string;
  mold_id: string;
  type: PoType;
  status: PoStatus;
  supplier: { name: string } | null;
  items: { id: string; description: string; qty: number; amount: number }[];
};
type TaskRaw = {
  mold_id: string;
  process_id: string;
  equipment_id: string | null;
  planned_minutes: number | null;
  actual_minutes: number;
  status: TaskStatus;
  is_outsourced: boolean;
  process: { name: string } | null;
};
type AdjRaw = { id: string; mold_id: string; category: CostCategory; amount: number; cost_date: string; memo: string };

interface Inputs {
  rates: LaborRate[];
  logs: LogRaw[];
  pos: PoRaw[];
  tasks: TaskRaw[];
  adjs: AdjRaw[];
}

async function loadInputs(companyId: string, moldIds: string[]): Promise<Inputs> {
  const supabase = await createClient();
  const [rates, logs, pos, tasks, adjs] = await Promise.all([
    getLaborRates(companyId),
    inChunks(moldIds, async (ids) => {
      const { data } = await supabase
        .from("work_logs")
        .select("id,mold_id,work_minutes,started_at,equipment_id,task:mold_tasks(process_id,process:processes(name)),worker:workers(name),equipment:equipment(name)")
        .eq("company_id", companyId)
        .in("mold_id", ids)
        .not("ended_at", "is", null)
        .order("started_at");
      return (data ?? []) as unknown as LogRaw[];
    }),
    inChunks(moldIds, async (ids) => {
      const { data } = await supabase
        .from("purchase_orders")
        .select("id,po_no,mold_id,type,status,supplier:partners(name),items:purchase_order_items(id,description,qty,amount)")
        .eq("company_id", companyId)
        .in("mold_id", ids)
        .order("order_date");
      return (data ?? []) as unknown as PoRaw[];
    }),
    inChunks(moldIds, async (ids) => {
      const { data } = await supabase
        .from("mold_tasks")
        .select("mold_id,process_id,equipment_id,planned_minutes,actual_minutes,status,is_outsourced,process:processes(name)")
        .eq("company_id", companyId)
        .in("mold_id", ids);
      return (data ?? []) as unknown as TaskRaw[];
    }),
    inChunks(moldIds, async (ids) => {
      const { data } = await supabase
        .from("cost_adjustments")
        .select("id,mold_id,category,amount,cost_date,memo")
        .eq("company_id", companyId)
        .in("mold_id", ids)
        .order("cost_date");
      return (data ?? []) as unknown as AdjRaw[];
    }),
  ]);
  return { rates, logs, pos, tasks, adjs };
}

const toLog = (l: LogRaw): CostLog => ({
  minutes: Number(l.work_minutes ?? 0),
  date: kstDate(l.started_at),
  equipmentId: l.equipment_id,
  processId: l.task?.process_id ?? null,
});
const toPoItems = (p: PoRaw): CostPoItem[] => p.items.map((i) => ({ poType: p.type, poStatus: p.status, amount: Number(i.amount) }));
const toTask = (t: TaskRaw): CostTask => ({
  processId: t.process_id,
  processName: t.process?.name ?? "",
  equipmentId: t.equipment_id,
  plannedMinutes: t.planned_minutes,
  actualMinutes: Number(t.actual_minutes ?? 0),
  status: t.status,
  outsourced: t.is_outsourced,
});
const toAdj = (a: AdjRaw): CostAdjustment => ({ category: a.category, amount: Number(a.amount) });

function group<T extends { mold_id: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) (m.get(r.mold_id) ?? m.set(r.mold_id, []).get(r.mold_id)!).push(r);
  return m;
}

function computeAll(inp: Inputs, molds: { id: string; contract: number; target: number | null }[], today: string): Map<string, MoldCost> {
  const logs = group(inp.logs);
  const pos = group(inp.pos);
  const tasks = group(inp.tasks);
  const adjs = group(inp.adjs);
  const out = new Map<string, MoldCost>();
  for (const m of molds) {
    out.set(
      m.id,
      moldCost({
        logs: (logs.get(m.id) ?? []).map(toLog),
        poItems: (pos.get(m.id) ?? []).flatMap(toPoItems),
        adjustments: (adjs.get(m.id) ?? []).map(toAdj),
        tasks: (tasks.get(m.id) ?? []).map(toTask),
        rates: inp.rates,
        contract: m.contract,
        targetCost: m.target,
        today,
      }),
    );
  }
  return out;
}

export interface CostListFilters {
  status: "open" | "done" | "all";
  q?: string;
  from?: string;
  to?: string;
}

export interface CostRow extends MoldCost {
  moldId: string;
  moldNo: string;
  moldName: string;
  customer: string;
  status: MoldStatus;
  orderDate: string | null;
}

type MoldRaw = {
  id: string;
  mold_no: string;
  name: string;
  status: MoldStatus;
  order: { order_date: string | null; customer: { name: string } | null } | null;
  mold_finance: { contract_amount: number; target_cost: number | null } | { contract_amount: number; target_cost: number | null }[] | null;
};
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/** S70 금형 원가 목록 */
export async function listCosts(companyId: string, f: CostListFilters, today: string): Promise<CostRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("molds")
    .select("id,mold_no,name,status,order:orders(order_date,customer:partners(name)),mold_finance(contract_amount,target_cost)")
    .eq("company_id", companyId)
    .neq("status", "cancelled");
  if (f.status === "open") q = q.not("status", "in", "(done,delivered)");
  if (f.status === "done") q = q.in("status", ["done", "delivered"]);
  const { data } = await q.order("mold_no", { ascending: false }).limit(500);
  let molds = ((data ?? []) as unknown as MoldRaw[]).map((m) => {
    const fin = one(m.mold_finance);
    return {
      id: m.id,
      moldNo: m.mold_no,
      moldName: m.name,
      status: m.status,
      customer: m.order?.customer?.name ?? "",
      orderDate: m.order?.order_date ?? null,
      contract: Number(fin?.contract_amount ?? 0),
      target: fin?.target_cost == null ? null : Number(fin.target_cost),
    };
  });
  if (f.from) molds = molds.filter((m) => m.orderDate && m.orderDate >= f.from!);
  if (f.to) molds = molds.filter((m) => m.orderDate && m.orderDate <= f.to!);
  if (f.q) {
    const k = f.q.toLowerCase();
    molds = molds.filter((m) => [m.moldNo, m.moldName, m.customer].some((s) => s.toLowerCase().includes(k)));
  }
  if (molds.length === 0) return [];
  const costs = computeAll(await loadInputs(companyId, molds.map((m) => m.id)), molds, today);
  return molds.map((m) => ({ ...costs.get(m.id)!, moldId: m.id, moldNo: m.moldNo, moldName: m.moldName, customer: m.customer, status: m.status, orderDate: m.orderDate }));
}

export interface CostPoLine {
  poId: string;
  poNo: string;
  supplier: string;
  status: PoStatus;
  counted: boolean;
  description: string;
  qty: number;
  amount: number;
}

export interface CostLogLine {
  id: string;
  date: string;
  worker: string;
  process: string;
  equipment: string | null;
  minutes: number;
  rate: number;
  amount: number;
}

export interface CostDetail {
  moldId: string;
  moldNo: string;
  moldName: string;
  customer: string;
  status: MoldStatus;
  cost: MoldCost;
  material: CostPoLine[];
  outsourcing: CostPoLine[];
  internal: CostLogLine[];
  adjustments: { id: string; category: CostCategory; amount: number; cost_date: string; memo: string }[];
  /** 각 칸에 더해진 기타 비용 (근거 탭 합계 맞추기) */
  adjBy: Record<CostCategory, number>;
}

/** S71 금형 원가 상세 (근거 포함) */
export async function getCostDetail(companyId: string, moldId: string, today: string): Promise<CostDetail | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("molds")
    .select("id,mold_no,name,status,order:orders(order_date,customer:partners(name)),mold_finance(contract_amount,target_cost)")
    .eq("company_id", companyId)
    .eq("id", moldId)
    .maybeSingle();
  if (!data) return null;
  const m = data as unknown as MoldRaw;
  const fin = one(m.mold_finance);
  const inp = await loadInputs(companyId, [moldId]);
  const cost = computeAll(inp, [{ id: moldId, contract: Number(fin?.contract_amount ?? 0), target: fin?.target_cost == null ? null : Number(fin.target_cost) }], today).get(moldId)!;
  const poLines = (type: "material" | "outsourcing") =>
    inp.pos
      .filter((p) => (type === "outsourcing" ? p.type === "outsourcing" : p.type !== "outsourcing"))
      .flatMap((p) =>
        p.items.map((i) => ({
          poId: p.id,
          poNo: p.po_no,
          supplier: p.supplier?.name ?? "",
          status: p.status,
          counted: poCounts(p.status),
          description: i.description,
          qty: Number(i.qty),
          amount: Number(i.amount),
        })),
      );
  const adjBy: Record<CostCategory, number> = { material: 0, outsourcing: 0, internal: 0, other: 0 };
  for (const a of inp.adjs) adjBy[a.category] += Number(a.amount);
  return {
    moldId,
    moldNo: m.mold_no,
    moldName: m.name,
    customer: m.order?.customer?.name ?? "",
    status: m.status,
    cost,
    material: poLines("material"),
    outsourcing: poLines("outsourcing"),
    internal: inp.logs.map((l) => {
      const c = toLog(l);
      const rate = pickRate(inp.rates, c);
      return {
        id: l.id,
        date: c.date,
        worker: l.worker?.name ?? "",
        process: l.task?.process?.name ?? "",
        equipment: l.equipment?.name ?? null,
        minutes: c.minutes,
        rate,
        amount: laborCost(c.minutes, rate),
      };
    }),
    adjustments: inp.adjs.map((a) => ({ id: a.id, category: a.category, amount: Number(a.amount), cost_date: a.cost_date, memo: a.memo })),
    adjBy,
  };
}

export interface RateHistoryRow {
  id: string;
  targetType: "company" | "process" | "equipment";
  targetId: string | null;
  targetName: string;
  rate: number;
  effectiveFrom: string;
  createdAt: string;
}

/** S72 임률 설정: 대상 목록 + 이력 */
export async function getRateSettings(companyId: string) {
  const supabase = await createClient();
  const [{ data: processes }, { data: equipment }, { data: rates }] = await Promise.all([
    supabase.from("processes").select("id,name,code").eq("company_id", companyId).eq("active", true).order("sort"),
    supabase.from("equipment").select("id,name,code").eq("company_id", companyId).eq("active", true).order("sort").order("code"),
    supabase
      .from("labor_rates")
      .select("id,target_type,target_id,rate_per_hour,effective_from,created_at")
      .eq("company_id", companyId)
      .order("effective_from", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  const names = new Map<string, string>();
  for (const p of processes ?? []) names.set(p.id as string, p.name as string);
  for (const e of equipment ?? []) names.set(e.id as string, `${e.code} ${e.name}`);
  const history: RateHistoryRow[] = (rates ?? []).map((r) => ({
    id: r.id as string,
    targetType: r.target_type as RateHistoryRow["targetType"],
    targetId: (r.target_id as string | null) ?? null,
    targetName: r.target_id ? (names.get(r.target_id as string) ?? "") : "",
    rate: Number(r.rate_per_hour),
    effectiveFrom: String(r.effective_from),
    createdAt: String(r.created_at),
  }));
  return {
    processes: (processes ?? []).map((p) => ({ id: p.id as string, name: p.name as string })),
    equipment: (equipment ?? []).map((e) => ({ id: e.id as string, name: `${e.code} ${e.name}` })),
    history,
  };
}
