import "server-only";
import { MONITOR_STAGES, OPTIONAL_STAGES, inThisWeek, stageCell, type MonitorStage, type StageCell, type StageTaskLike, type WorkCalendar } from "@mes/core";
import { getEquipmentBoard, type BoardCard } from "@/lib/data/equipment";
import { createAdminClient } from "@/lib/supabase/server";
import type { Signal } from "@/lib/types";

/*
 * S80 생산현황 모니터링 데이터 (PRD 7.10).
 * 작업자도 보는 화면이라 설비 현황(D-037)처럼 서버가 서비스 키로 읽는다. 모든 쿼리에 company_id 필수.
 * 금액은 읽지도 보여 주지도 않는다.
 */

export interface MonitorMold {
  id: string;
  moldNo: string;
  name: string;
  dueDate: string | null;
  progress: number;
  signal: Signal | null;
  cells: Partial<Record<MonitorStage, StageCell | null>>;
}

export interface WorkingNow {
  logId: string;
  workerName: string;
  moldId: string;
  moldNo: string;
  processName: string;
  equipmentName: string | null;
  startedAt: string;
  paused: boolean;
}

export interface MonitorData {
  kpi: { inProgress: number; dueThisWeek: number; late: number; workingPeople: number; avgUtilization: number | null };
  stages: MonitorStage[];
  molds: MonitorMold[];
  working: WorkingNow[];
  equipment: BoardCard[];
}

const CLOSED = "(done,delivered,cancelled)";

export async function getMonitor(companyId: string, cal: WorkCalendar, today: string, nowMs: number): Promise<MonitorData> {
  const db = createAdminClient();

  const [{ data: moldRows }, { data: openLogs }, board] = await Promise.all([
    db
      .from("molds")
      .select("id,mold_no,name,due_date,progress_pct,signal")
      .eq("company_id", companyId)
      .not("status", "in", CLOSED)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("mold_no")
      .limit(300),
    db
      .from("work_logs")
      .select("id,worker_id,mold_id,mold_task_id,equipment_id,started_at")
      .eq("company_id", companyId)
      .is("ended_at", null)
      .order("started_at")
      .limit(500),
    getEquipmentBoard(companyId, cal, nowMs),
  ]);

  const molds = moldRows ?? [];
  const moldIds = molds.map((m) => m.id as string);

  // 공정 단계별 상태 모으기
  const tasksByMold = new Map<string, Map<MonitorStage, StageTaskLike[]>>();
  for (let i = 0; i < moldIds.length; i += 100) {
    const { data: tasks } = await db
      .from("mold_tasks")
      .select("mold_id,status,planned_end,process:processes(stage)")
      .eq("company_id", companyId)
      .in("mold_id", moldIds.slice(i, i + 100));
    for (const tk of tasks ?? []) {
      const stage = (tk.process as unknown as { stage: MonitorStage } | null)?.stage;
      if (!stage) continue;
      const byStage = tasksByMold.get(tk.mold_id as string) ?? new Map<MonitorStage, StageTaskLike[]>();
      const list = byStage.get(stage) ?? [];
      list.push({ status: tk.status as StageTaskLike["status"], plannedEnd: (tk.planned_end as string | null) ?? null });
      byStage.set(stage, list);
      tasksByMold.set(tk.mold_id as string, byStage);
    }
  }

  const used = new Set<MonitorStage>();
  for (const byStage of tasksByMold.values()) for (const s of byStage.keys()) used.add(s);
  const stages = MONITOR_STAGES.filter((s) => !OPTIONAL_STAGES.includes(s) || used.has(s));

  const boardMolds: MonitorMold[] = molds.map((m) => {
    const byStage = tasksByMold.get(m.id as string);
    const cells: MonitorMold["cells"] = {};
    for (const s of stages) cells[s] = stageCell(byStage?.get(s) ?? [], today);
    return {
      id: m.id as string,
      moldNo: m.mold_no as string,
      name: m.name as string,
      dueDate: (m.due_date as string | null) ?? null,
      progress: Number(m.progress_pct ?? 0),
      signal: (m.signal as Signal | null) ?? null,
      cells,
    };
  });

  // 지금 작업 중
  const logs = openLogs ?? [];
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  const [{ data: workers }, { data: lmolds }, { data: ltasks }, { data: eqs }, { data: pauses }] = logs.length
    ? await Promise.all([
        db.from("workers").select("id,name").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.worker_id as string))),
        db.from("molds").select("id,mold_no").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.mold_id as string))),
        db.from("mold_tasks").select("id,process:processes(name)").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.mold_task_id as string))),
        db.from("equipment").select("id,name").eq("company_id", companyId).in("id", uniq(logs.map((l) => l.equipment_id as string | null))),
        db.from("work_log_pauses").select("work_log_id").eq("company_id", companyId).is("resumed_at", null).in("work_log_id", logs.map((l) => l.id as string)),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const workerName = new Map((workers ?? []).map((w) => [w.id as string, w.name as string]));
  const moldNo = new Map((lmolds ?? []).map((m) => [m.id as string, m.mold_no as string]));
  const procName = new Map((ltasks ?? []).map((tk) => [tk.id as string, (tk.process as unknown as { name: string } | null)?.name ?? ""]));
  const eqName = new Map((eqs ?? []).map((e) => [e.id as string, e.name as string]));
  const pausedIds = new Set((pauses ?? []).map((p) => p.work_log_id as string));

  const working: WorkingNow[] = logs.map((l) => ({
    logId: l.id as string,
    workerName: workerName.get(l.worker_id as string) ?? "",
    moldId: l.mold_id as string,
    moldNo: moldNo.get(l.mold_id as string) ?? "",
    processName: procName.get(l.mold_task_id as string) ?? "",
    equipmentName: l.equipment_id ? (eqName.get(l.equipment_id as string) ?? null) : null,
    startedAt: l.started_at as string,
    paused: pausedIds.has(l.id as string),
  }));

  return {
    kpi: {
      inProgress: boardMolds.length,
      dueThisWeek: boardMolds.filter((m) => m.dueDate && inThisWeek(m.dueDate, today)).length,
      late: boardMolds.filter((m) => m.signal === "red").length,
      workingPeople: new Set(logs.filter((l) => !pausedIds.has(l.id as string)).map((l) => l.worker_id as string)).size,
      avgUtilization: board.avgUtilization,
    },
    stages,
    molds: boardMolds,
    working,
    equipment: board.cards,
  };
}
