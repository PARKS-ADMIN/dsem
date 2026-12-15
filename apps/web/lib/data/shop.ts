import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import type { Signal, TaskStatus } from "@/lib/types";

/**
 * 현장 화면 조회. 단말에는 로그인 세션이 없으므로 서비스 키로 읽고, 모든 쿼리에 company_id 를 건다 (PRD 8.5).
 * 금액 정보는 읽지 않는다.
 */

export interface ShopTask {
  id: string;
  moldId: string;
  moldNo: string;
  moldName: string;
  dueDate: string | null;
  signal: Signal | null;
  processName: string;
  partName: string | null;
  equipmentId: string | null;
  equipmentName: string | null;
  plannedMinutes: number | null;
  plannedStart: string | null;
  status: TaskStatus;
  isOutsourced: boolean;
}

export interface OpenLog {
  id: string;
  taskId: string;
  moldNo: string;
  moldName: string;
  processName: string;
  partName: string | null;
  equipmentName: string | null;
  startedAt: string;
  /** 끝난 일시정지 합 (분) */
  pausedMinutes: number;
  /** 지금 일시정지 중이면 그 시작 시각 */
  pausedSince: string | null;
}

export interface Option {
  id: string;
  name: string;
}

const OPEN_STATUSES = ["waiting", "in_progress", "paused"];

type TaskRowRaw = {
  id: string;
  mold_id: string;
  part_id: string | null;
  process_id: string;
  equipment_id: string | null;
  planned_minutes: number | null;
  planned_start: string | null;
  status: TaskStatus;
  is_outsourced: boolean;
};

const TASK_COLS = "id,mold_id,part_id,process_id,equipment_id,planned_minutes,planned_start,status,is_outsourced";

/** 공정 줄에 금형번호·공정명·부품명·설비명을 붙인다 (진행 중이 아닌 금형은 뺀다) */
async function decorate(companyId: string, rows: TaskRowRaw[]): Promise<ShopTask[]> {
  if (rows.length === 0) return [];
  const db = createAdminClient();
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))];
  const [{ data: molds }, { data: procs }, { data: parts }, { data: equips }] = await Promise.all([
    db.from("molds").select("id,mold_no,name,due_date,signal,status").eq("company_id", companyId).in("id", uniq(rows.map((r) => r.mold_id))),
    db.from("processes").select("id,name").eq("company_id", companyId).in("id", uniq(rows.map((r) => r.process_id))),
    db.from("mold_parts").select("id,name,part_no").eq("company_id", companyId).in("id", uniq(rows.map((r) => r.part_id))),
    db.from("equipment").select("id,name").eq("company_id", companyId).in("id", uniq(rows.map((r) => r.equipment_id))),
  ]);
  const mById = new Map((molds ?? []).map((m) => [m.id as string, m]));
  const pById = new Map((procs ?? []).map((p) => [p.id as string, p.name as string]));
  const partById = new Map((parts ?? []).map((p) => [p.id as string, (p.part_no ? `${p.part_no} ${p.name}` : p.name) as string]));
  const eById = new Map((equips ?? []).map((e) => [e.id as string, e.name as string]));
  const out: ShopTask[] = [];
  for (const r of rows) {
    const m = mById.get(r.mold_id);
    if (!m || ["cancelled", "delivered"].includes(m.status as string)) continue;
    out.push({
      id: r.id,
      moldId: r.mold_id,
      moldNo: m.mold_no as string,
      moldName: (m.name as string) ?? "",
      dueDate: (m.due_date as string | null) ?? null,
      signal: (m.signal as Signal | null) ?? null,
      processName: pById.get(r.process_id) ?? "",
      partName: r.part_id ? (partById.get(r.part_id) ?? null) : null,
      equipmentId: r.equipment_id,
      equipmentName: r.equipment_id ? (eById.get(r.equipment_id) ?? null) : null,
      plannedMinutes: r.planned_minutes,
      plannedStart: r.planned_start,
      status: r.status,
      isOutsourced: r.is_outsourced,
    });
  }
  return out;
}

/** 오늘 내 작업: 나에게 배정됐고, 지시일이 없거나 오늘 이전인 안 끝난 공정 */
export async function getMyTasks(companyId: string, workerId: string, today: string): Promise<ShopTask[]> {
  const { data } = await createAdminClient()
    .from("mold_tasks")
    .select(TASK_COLS)
    .eq("company_id", companyId)
    .eq("assignee_worker_id", workerId)
    .in("status", OPEN_STATUSES)
    .or(`dispatch_date.is.null,dispatch_date.lte.${today}`)
    .order("planned_start", { ascending: true, nullsFirst: false })
    .order("seq")
    .limit(30);
  return decorate(companyId, (data ?? []) as TaskRowRaw[]);
}

/** 한 금형의 안 끝난 공정 (다른 작업 찾기) — 외주 공정은 현장에서 시작하지 않는다 */
export async function getMoldOpenTasks(companyId: string, moldId: string): Promise<ShopTask[]> {
  const { data } = await createAdminClient()
    .from("mold_tasks")
    .select(TASK_COLS)
    .eq("company_id", companyId)
    .eq("mold_id", moldId)
    .in("status", OPEN_STATUSES)
    .eq("is_outsourced", false)
    .order("seq");
  return decorate(companyId, (data ?? []) as TaskRowRaw[]);
}

export interface MoldHit {
  id: string;
  moldNo: string;
  name: string;
}

/** 금형번호 숫자로 찾기 (진행 중 금형만) */
export async function searchShopMolds(companyId: string, digits: string): Promise<MoldHit[]> {
  const q = digits.replace(/[^0-9A-Za-z-]/g, "").slice(0, 20);
  if (!q) return [];
  const { data } = await createAdminClient()
    .from("molds")
    .select("id,mold_no,name")
    .eq("company_id", companyId)
    .not("status", "in", "(cancelled,delivered,done)")
    .ilike("mold_no", `%${q}%`)
    .order("mold_no", { ascending: false })
    .limit(10);
  return (data ?? []).map((m) => ({ id: m.id as string, moldNo: m.mold_no as string, name: (m.name as string) ?? "" }));
}

/** 최근 금형 5개: 내가 최근 작업한 금형, 모자라면 최근 바뀐 진행 중 금형 */
export async function getRecentMolds(companyId: string, workerId: string): Promise<MoldHit[]> {
  const db = createAdminClient();
  const { data: logs } = await db
    .from("work_logs")
    .select("mold_id,started_at")
    .eq("company_id", companyId)
    .eq("worker_id", workerId)
    .order("started_at", { ascending: false })
    .limit(50);
  const ids: string[] = [];
  for (const l of logs ?? []) if (!ids.includes(l.mold_id as string)) ids.push(l.mold_id as string);
  const { data: mine } = ids.length
    ? await db.from("molds").select("id,mold_no,name,status").eq("company_id", companyId).in("id", ids.slice(0, 10))
    : { data: [] };
  const active = (mine ?? []).filter((m) => !["cancelled", "delivered", "done"].includes(m.status as string));
  const ordered = ids.map((id) => active.find((m) => m.id === id)).filter((m) => m !== undefined);
  let list = ordered.slice(0, 5);
  if (list.length < 5) {
    const { data: more } = await db
      .from("molds")
      .select("id,mold_no,name,status")
      .eq("company_id", companyId)
      .not("status", "in", "(cancelled,delivered,done)")
      .order("updated_at", { ascending: false })
      .limit(10);
    for (const m of more ?? []) if (list.length < 5 && !list.some((x) => x.id === m.id)) list = [...list, m];
  }
  return list.map((m) => ({ id: m.id as string, moldNo: m.mold_no as string, name: (m.name as string) ?? "" }));
}

/** 작업자의 진행 중 작업 1개 (없으면 null) */
export async function getOpenLog(companyId: string, workerId: string): Promise<OpenLog | null> {
  const db = createAdminClient();
  const { data: log } = await db
    .from("work_logs")
    .select("id,mold_task_id,equipment_id,started_at")
    .eq("company_id", companyId)
    .eq("worker_id", workerId)
    .is("ended_at", null)
    .maybeSingle();
  if (!log) return null;
  return describeLog(companyId, log as { id: string; mold_task_id: string; equipment_id: string | null; started_at: string });
}

/** 작업일보 한 건을 화면용으로 (종료 입력 화면에서도 씀) */
export async function describeLog(
  companyId: string,
  log: { id: string; mold_task_id: string; equipment_id: string | null; started_at: string },
): Promise<OpenLog | null> {
  const db = createAdminClient();
  const [{ data: task }, { data: pauses }, { data: equip }] = await Promise.all([
    db.from("mold_tasks").select(TASK_COLS).eq("company_id", companyId).eq("id", log.mold_task_id).maybeSingle(),
    db.from("work_log_pauses").select("paused_at,resumed_at").eq("company_id", companyId).eq("work_log_id", log.id),
    log.equipment_id
      ? db.from("equipment").select("name").eq("company_id", companyId).eq("id", log.equipment_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!task) return null;
  const [d] = await decorateAny(companyId, [task as TaskRowRaw]);
  let paused = 0;
  let since: string | null = null;
  for (const p of pauses ?? []) {
    if (p.resumed_at) paused += (Date.parse(p.resumed_at) - Date.parse(p.paused_at)) / 60_000;
    else since = p.paused_at as string;
  }
  return {
    id: log.id,
    taskId: log.mold_task_id,
    moldNo: d?.moldNo ?? "",
    moldName: d?.moldName ?? "",
    processName: d?.processName ?? "",
    partName: d?.partName ?? null,
    equipmentName: (equip?.name as string | undefined) ?? null,
    startedAt: log.started_at,
    pausedMinutes: Math.round(paused),
    pausedSince: since,
  };
}

/** decorate 와 같지만 취소·납품된 금형도 남긴다 (이미 시작한 기록 표시용) */
async function decorateAny(companyId: string, rows: TaskRowRaw[]): Promise<(ShopTask | undefined)[]> {
  const db = createAdminClient();
  const r = rows[0];
  const [{ data: m }, { data: p }, { data: part }] = await Promise.all([
    db.from("molds").select("mold_no,name").eq("company_id", companyId).eq("id", r.mold_id).maybeSingle(),
    db.from("processes").select("name").eq("company_id", companyId).eq("id", r.process_id).maybeSingle(),
    r.part_id
      ? db.from("mold_parts").select("name,part_no").eq("company_id", companyId).eq("id", r.part_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  return [
    {
      id: r.id,
      moldId: r.mold_id,
      moldNo: (m?.mold_no as string) ?? "",
      moldName: (m?.name as string) ?? "",
      dueDate: null,
      signal: null,
      processName: (p?.name as string) ?? "",
      partName: part ? ((part.part_no ? `${part.part_no} ${part.name}` : part.name) as string) : null,
      equipmentId: r.equipment_id,
      equipmentName: null,
      plannedMinutes: r.planned_minutes,
      plannedStart: r.planned_start,
      status: r.status,
      isOutsourced: r.is_outsourced,
    },
  ];
}

export interface ShopRefs {
  equipment: Option[];
  downtimeReasons: Option[];
  defectTypes: Option[];
  /** 진행 중 비가동: 설비id → {id, 사유, 시작} */
  openDowntime: { id: string; equipmentId: string; reasonName: string; startedAt: string }[];
}

export async function getShopRefs(companyId: string): Promise<ShopRefs> {
  const db = createAdminClient();
  const [{ data: equipment }, { data: reasons }, { data: defects }, { data: open }] = await Promise.all([
    db.from("equipment").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("name"),
    db.from("downtime_reasons").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
    db.from("defect_types").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
    db.from("downtime_events").select("id,equipment_id,reason_id,started_at").eq("company_id", companyId).is("ended_at", null),
  ]);
  const reasonName = new Map((reasons ?? []).map((r) => [r.id as string, r.name as string]));
  return {
    equipment: (equipment ?? []) as Option[],
    downtimeReasons: (reasons ?? []) as Option[],
    defectTypes: (defects ?? []) as Option[],
    openDowntime: (open ?? []).map((d) => ({
      id: d.id as string,
      equipmentId: d.equipment_id as string,
      reasonName: reasonName.get(d.reason_id as string) ?? "",
      startedAt: d.started_at as string,
    })),
  };
}
