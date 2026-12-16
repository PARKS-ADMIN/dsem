import "server-only";
import { reworkActual, topCounts, unbilledTotal, type LaborRate, type ReworkLog } from "@mes/core";
import { getNames } from "@/lib/data/molds";
import { createClient } from "@/lib/supabase/server";
import type { ChangeRequester, ChangeStatus, ChangeType, TaskStatus } from "@/lib/types";

/*
 * 변경이력 S60·S61 데이터. 작업자는 못 본다(RLS) — 로그인 사용자 권한으로 읽는다.
 * 실제 추가 시간·원가는 '재작업 공정'(mold_tasks.change_record_id) 의 작업일보에서 자동 계산.
 */

export interface ChangeListFilters {
  type?: ChangeType;
  status?: ChangeStatus;
  q?: string; // 금형번호·제목·변경번호
  from?: string;
  to?: string;
  billable?: "billable" | "unbilled";
  moldId?: string;
}

export interface ChangeRow {
  id: string;
  change_no: string;
  requested_on: string;
  moldId: string;
  moldNo: string;
  type: ChangeType;
  title: string;
  tryout_round: number | null;
  est_minutes: number | null;
  actualMinutes: number;
  actualCost: number;
  billable: boolean;
  bill_amount: number | null;
  billed: boolean;
  status: ChangeStatus;
  assignee: string | null;
  processName: string | null;
  defectName: string | null;
}

const LIST_COLS =
  "id,change_no,requested_on,mold_id,type,title,tryout_round,est_minutes,billable,bill_amount,billed,status,assignee_user_id," +
  "mold:molds(mold_no),defect:defect_types(name),task:mold_tasks!change_records_company_id_task_id_fkey(process:processes(name))," +
  "rework:mold_tasks!mold_tasks_change_record_fk(id)";

type ListRaw = {
  id: string;
  change_no: string;
  requested_on: string;
  mold_id: string;
  type: ChangeType;
  title: string;
  tryout_round: number | null;
  est_minutes: number | null;
  billable: boolean;
  bill_amount: number | null;
  billed: boolean;
  status: ChangeStatus;
  assignee_user_id: string | null;
  mold: { mold_no: string } | null;
  defect: { name: string } | null;
  task: { process: { name: string } | null } | null;
  rework: { id: string }[];
};

/** 회사 임률 전부 (PRD 10.4 규칙으로 고른다) */
export async function getLaborRates(companyId: string): Promise<LaborRate[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("labor_rates").select("target_type,target_id,rate_per_hour,effective_from").eq("company_id", companyId);
  return (data ?? []).map((r) => ({
    targetType: r.target_type as LaborRate["targetType"],
    targetId: (r.target_id as string | null) ?? null,
    ratePerHour: Number(r.rate_per_hour),
    effectiveFrom: String(r.effective_from),
  }));
}

/** 재작업 공정들의 작업일보 → 공정별 작업 기록 */
async function reworkLogs(companyId: string, taskIds: string[]): Promise<Map<string, ReworkLog[]>> {
  const out = new Map<string, ReworkLog[]>();
  if (taskIds.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("work_logs")
    .select("mold_task_id,work_minutes,started_at,equipment_id,task:mold_tasks(process_id)")
    .eq("company_id", companyId)
    .in("mold_task_id", taskIds)
    .not("ended_at", "is", null);
  for (const l of data ?? []) {
    const k = l.mold_task_id as string;
    const list = out.get(k) ?? [];
    list.push({
      minutes: Number(l.work_minutes ?? 0),
      date: new Date(l.started_at as string).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }),
      equipmentId: (l.equipment_id as string | null) ?? null,
      processId: (l.task as unknown as { process_id: string } | null)?.process_id ?? null,
    });
    out.set(k, list);
  }
  return out;
}

export async function listChanges(companyId: string, f: ChangeListFilters): Promise<ChangeRow[]> {
  const supabase = await createClient();
  let q = supabase.from("change_records").select(LIST_COLS).eq("company_id", companyId);
  if (f.type) q = q.eq("type", f.type);
  if (f.status) q = q.eq("status", f.status);
  if (f.moldId) q = q.eq("mold_id", f.moldId);
  if (f.from) q = q.gte("requested_on", f.from);
  if (f.to) q = q.lte("requested_on", f.to);
  if (f.billable) q = q.eq("billable", true);
  if (f.billable === "unbilled") q = q.eq("billed", false);
  const { data } = await q.order("requested_on", { ascending: false }).order("change_no", { ascending: false }).limit(500);
  const raw = (data ?? []) as unknown as ListRaw[];
  const [rates, logs, names] = await Promise.all([
    getLaborRates(companyId),
    reworkLogs(companyId, raw.flatMap((r) => r.rework.map((x) => x.id))),
    getNames(raw.map((r) => r.assignee_user_id ?? "")),
  ]);
  let rows: ChangeRow[] = raw.map((r) => {
    const actual = reworkActual(r.rework.flatMap((x) => logs.get(x.id) ?? []), rates);
    return {
      id: r.id,
      change_no: r.change_no,
      requested_on: r.requested_on,
      moldId: r.mold_id,
      moldNo: r.mold?.mold_no ?? "",
      type: r.type,
      title: r.title,
      tryout_round: r.tryout_round,
      est_minutes: r.est_minutes,
      actualMinutes: actual.minutes,
      actualCost: actual.cost,
      billable: r.billable,
      bill_amount: r.bill_amount == null ? null : Number(r.bill_amount),
      billed: r.billed,
      status: r.status,
      assignee: r.assignee_user_id ? (names.get(r.assignee_user_id) ?? null) : null,
      processName: r.task?.process?.name ?? null,
      defectName: r.defect?.name ?? null,
    };
  });
  if (f.q) {
    const k = f.q.trim().toLowerCase();
    rows = rows.filter((r) => [r.change_no, r.moldNo, r.title].some((s) => s.toLowerCase().includes(k)));
  }
  return rows;
}

export interface ChangeStats {
  monthCount: number;
  topProcesses: { name: string; count: number }[];
  topReasons: { name: string; count: number }[];
  unbilled: number;
  unbilledCount: number;
}

/** S60 위쪽 카드: 이번 달 건수, 최근 3개월 불량 공정·사유 상위 3, 미청구 합계 (경영자 리포트와 같은 계산) */
export async function getChangeStats(companyId: string, today: string): Promise<ChangeStats> {
  const supabase = await createClient();
  const monthStart = `${today.slice(0, 7)}-01`;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 3);
  const since = d.toISOString().slice(0, 10);
  const [{ count }, { data: defects }, unbilled] = await Promise.all([
    supabase.from("change_records").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("requested_on", monthStart),
    supabase
      .from("change_records")
      .select("defect:defect_types(name),task:mold_tasks!change_records_company_id_task_id_fkey(process:processes(name))")
      .eq("company_id", companyId)
      .eq("type", "defect")
      .gte("requested_on", since),
    getUnbilled(companyId),
  ]);
  type D = { defect: { name: string } | null; task: { process: { name: string } | null } | null };
  const rows = (defects ?? []) as unknown as D[];
  return {
    monthCount: count ?? 0,
    topProcesses: topCounts(rows.map((r) => r.task?.process?.name)),
    topReasons: topCounts(rows.map((r) => r.defect?.name)),
    ...unbilled,
  };
}

/** 미청구 합계: 청구 대상이면서 아직 청구 안 한 변경 (S60 카드·경영자 리포트 공용) */
export async function getUnbilled(companyId: string): Promise<{ unbilled: number; unbilledCount: number }> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("change_records")
    .select("billable,billed,bill_amount")
    .eq("company_id", companyId)
    .eq("billable", true)
    .eq("billed", false);
  const rows = (data ?? []).map((r) => ({ billable: !!r.billable, billed: !!r.billed, billAmount: r.bill_amount == null ? null : Number(r.bill_amount) }));
  return { unbilled: unbilledTotal(rows), unbilledCount: rows.length };
}

export interface ReworkTask {
  id: string;
  seq: number;
  processName: string;
  status: TaskStatus;
  planned_minutes: number | null;
  minutes: number;
  cost: number;
}

export interface ChangeDetail {
  id: string;
  change_no: string;
  mold_id: string;
  moldNo: string;
  moldName: string;
  type: ChangeType;
  title: string;
  description: string | null;
  requester: ChangeRequester;
  requested_on: string;
  tryout_round: number | null;
  task_id: string | null;
  defect_type_id: string | null;
  revision: string | null;
  est_minutes: number | null;
  est_cost: number | null;
  billable: boolean;
  bill_amount: number | null;
  billed: boolean;
  billed_on: string | null;
  status: ChangeStatus;
  assignee_user_id: string | null;
  source_work_log_id: string | null;
  done_at: string | null;
  rework: ReworkTask[];
  actual: { minutes: number; cost: number };
}

export async function getChange(companyId: string, id: string): Promise<ChangeDetail | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("change_records")
    .select(
      "id,change_no,mold_id,type,title,description,requester,requested_on,tryout_round,task_id,defect_type_id,revision,est_minutes,est_cost," +
        "billable,bill_amount,billed,billed_on,status,assignee_user_id,source_work_log_id,done_at,mold:molds(mold_no,name)," +
        "rework:mold_tasks!mold_tasks_change_record_fk(id,seq,status,planned_minutes,process:processes(name))",
    )
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  type Raw = Omit<ChangeDetail, "moldNo" | "moldName" | "rework" | "actual"> & {
    mold: { mold_no: string; name: string } | null;
    rework: { id: string; seq: number; status: TaskStatus; planned_minutes: number | null; process: { name: string } | null }[];
  };
  const { mold, rework, ...r } = data as unknown as Raw;
  const [rates, logs] = await Promise.all([getLaborRates(companyId), reworkLogs(companyId, rework.map((x) => x.id))]);
  const tasks = rework
    .sort((a, b) => a.seq - b.seq)
    .map((x) => {
      const a = reworkActual(logs.get(x.id) ?? [], rates);
      return { id: x.id, seq: x.seq, processName: x.process?.name ?? "", status: x.status, planned_minutes: x.planned_minutes, minutes: a.minutes, cost: a.cost };
    });
  return {
    ...r,
    est_cost: r.est_cost == null ? null : Number(r.est_cost),
    bill_amount: r.bill_amount == null ? null : Number(r.bill_amount),
    moldNo: mold?.mold_no ?? "",
    moldName: mold?.name ?? "",
    rework: tasks,
    actual: { minutes: tasks.reduce((s, x) => s + x.minutes, 0), cost: tasks.reduce((s, x) => s + x.cost, 0) },
  };
}

type Opt = { id: string; label: string };

/** 변경 등록 화면 고르기 목록 */
export async function getChangeFormOptions(companyId: string) {
  const supabase = await createClient();
  const [{ data: molds }, { data: processes }, { data: defects }, { data: members }] = await Promise.all([
    supabase.from("molds").select("id,mold_no,name").eq("company_id", companyId).neq("status", "cancelled").order("mold_no", { ascending: false }).limit(500),
    supabase.from("processes").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
    supabase.from("defect_types").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
    supabase.from("memberships").select("user_id,role").eq("company_id", companyId).eq("status", "active").in("role", ["admin", "manager"]),
  ]);
  const names = await getNames((members ?? []).map((m) => m.user_id as string));
  return {
    molds: (molds ?? []).map((m) => ({ id: m.id as string, label: `${m.mold_no} ${m.name}` })) as Opt[],
    processes: (processes ?? []).map((p) => ({ id: p.id as string, label: p.name as string })) as Opt[],
    defectTypes: (defects ?? []).map((p) => ({ id: p.id as string, label: p.name as string })) as Opt[],
    members: (members ?? [])
      .map((m) => ({ id: m.user_id as string, label: names.get(m.user_id as string) || "" }))
      .sort((a, b) => a.label.localeCompare(b.label, "ko")) as Opt[],
  };
}

/** 금형의 공정 (관련 공정 고르기) */
export async function getMoldTaskOptions(companyId: string, moldId: string): Promise<Opt[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("mold_tasks")
    .select("id,seq,status,process:processes(name)")
    .eq("company_id", companyId)
    .eq("mold_id", moldId)
    .neq("status", "cancelled")
    .order("seq");
  return (data ?? []).map((x) => ({ id: x.id as string, label: `${x.seq}. ${(x.process as unknown as { name: string } | null)?.name ?? ""}` }));
}
