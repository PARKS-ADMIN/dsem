import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Signal, TaskStatus } from "@/lib/types";

/** 공정계획(S32)·작업지시(S34)용 공정 줄. 사용자 권한(RLS)으로 읽는다 */
export interface PlanTask {
  id: string;
  moldId: string;
  seq: number;
  processId: string;
  processName: string;
  partName: string | null;
  equipmentId: string | null;
  assigneeId: string | null;
  dispatchDate: string | null;
  start: string | null;
  end: string | null;
  minutes: number | null;
  status: TaskStatus;
  isOutsourced: boolean;
  note: string | null;
}

export interface PlanMold {
  id: string;
  moldNo: string;
  name: string;
  due: string | null;
  expected: string | null;
  signal: Signal | null;
  progress: number;
}

export interface PlanData {
  molds: PlanMold[];
  tasks: PlanTask[];
  equipment: { id: string; name: string }[];
  workers: { id: string; name: string }[];
  processes: { id: string; name: string }[];
}

/** 진행 중인 금형(취소·납품 제외)의 공정 전체 */
export async function getPlanData(companyId: string): Promise<PlanData> {
  const supabase = await createClient();
  const [{ data: molds }, { data: equipment }, { data: workers }, { data: processes }] = await Promise.all([
    supabase
      .from("molds")
      .select("id,mold_no,name,due_date,expected_finish,signal,progress_pct")
      .eq("company_id", companyId)
      .not("status", "in", "(cancelled,delivered)")
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("mold_no")
      .limit(500),
    supabase.from("equipment").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("code"),
    supabase.from("workers").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("name"),
    supabase.from("processes").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
  ]);
  const moldIds = (molds ?? []).map((m) => m.id as string);
  const tasks: PlanTask[] = [];
  const procName = new Map((processes ?? []).map((p) => [p.id as string, p.name as string]));
  for (let i = 0; i < moldIds.length; i += 100) {
    const { data } = await supabase
      .from("mold_tasks")
      .select(
        "id,mold_id,seq,process_id,part_id,equipment_id,assignee_worker_id,dispatch_date,planned_start,planned_end,planned_minutes,status,is_outsourced,note,process:processes(name),part:mold_parts(name,part_no)",
      )
      .eq("company_id", companyId)
      .in("mold_id", moldIds.slice(i, i + 100))
      .neq("status", "cancelled")
      .order("seq");
    for (const r of data ?? []) {
      const proc = r.process as unknown as { name: string } | null;
      const part = r.part as unknown as { name: string; part_no: string | null } | null;
      tasks.push({
        id: r.id,
        moldId: r.mold_id,
        seq: r.seq,
        processId: r.process_id,
        processName: proc?.name ?? procName.get(r.process_id) ?? "",
        partName: part ? [part.part_no, part.name].filter(Boolean).join(" ") : null,
        equipmentId: r.equipment_id,
        assigneeId: r.assignee_worker_id,
        dispatchDate: r.dispatch_date,
        start: r.planned_start,
        end: r.planned_end,
        minutes: r.planned_minutes,
        status: r.status,
        isOutsourced: r.is_outsourced,
        note: r.note,
      });
    }
  }
  return {
    molds: (molds ?? []).map((m) => ({
      id: m.id,
      moldNo: m.mold_no,
      name: m.name ?? "",
      due: m.due_date,
      expected: m.expected_finish,
      signal: m.signal,
      progress: Number(m.progress_pct ?? 0),
    })),
    tasks,
    equipment: (equipment ?? []) as { id: string; name: string }[],
    workers: (workers ?? []) as { id: string; name: string }[],
    processes: (processes ?? []) as { id: string; name: string }[],
  };
}
