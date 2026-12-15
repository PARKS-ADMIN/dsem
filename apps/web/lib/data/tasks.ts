import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { EquipmentType, TaskStatus } from "@/lib/types";

export interface TaskRow {
  id: string;
  seq: number;
  process_id: string;
  processName: string;
  part_id: string | null;
  equipment_id: string | null;
  assignee_worker_id: string | null;
  planned_start: string | null;
  planned_end: string | null;
  planned_minutes: number | null;
  actual_minutes: number;
  actual_start: string | null;
  actual_end: string | null;
  status: TaskStatus;
  is_outsourced: boolean;
  note: string | null;
}

/** S31 공정·일정 탭 */
export async function getTasks(moldId: string): Promise<TaskRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("mold_tasks")
    .select(
      "id,seq,process_id,part_id,equipment_id,assignee_worker_id,planned_start,planned_end,planned_minutes,actual_minutes,actual_start,actual_end,status,is_outsourced,note,process:processes(name)",
    )
    .eq("mold_id", moldId)
    .order("seq");
  return ((data ?? []) as unknown as (Omit<TaskRow, "processName"> & { process: { name: string } | { name: string }[] | null })[]).map(
    ({ process, ...t }) => ({ ...t, processName: (Array.isArray(process) ? process[0]?.name : process?.name) ?? "" }),
  );
}

export interface EquipmentOption {
  id: string;
  code: string;
  name: string;
  type: EquipmentType;
}

export async function getEquipmentOptions(companyId: string): Promise<EquipmentOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("equipment")
    .select("id,code,name,type")
    .eq("company_id", companyId)
    .eq("active", true)
    .order("sort")
    .order("code");
  return (data ?? []) as EquipmentOption[];
}

/** 공정 담당자로 고를 작업자 (사용 중인 사람만) */
export async function getWorkerOptions(companyId: string): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("workers").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("name");
  return (data ?? []) as { id: string; name: string }[];
}

/** 금형 개요의 공정 진행 요약 칸 */
export async function getTaskStrip(moldId: string): Promise<{ name: string; status: TaskStatus }[]> {
  const rows = await getTasks(moldId);
  return rows.filter((r) => r.status !== "cancelled").map((r) => ({ name: r.processName, status: r.status }));
}
