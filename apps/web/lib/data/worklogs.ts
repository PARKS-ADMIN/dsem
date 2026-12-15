import "server-only";
import { addDays, logAnomalies, type Anomaly } from "@mes/core";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { TaskStatus, WorkResult } from "@/lib/types";

/** S43 작업일보 한 줄 */
export interface WorkLogRow {
  id: string;
  workerId: string;
  workerName: string;
  moldId: string;
  moldNo: string;
  taskId: string;
  processName: string;
  partName: string | null;
  equipmentId: string | null;
  equipmentName: string | null;
  startedAt: string;
  endedAt: string | null;
  pausedMinutes: number;
  workMinutes: number | null;
  result: WorkResult | null;
  defectTypeId: string | null;
  defectName: string | null;
  inspectionValues: number[];
  note: string | null;
  photoCount: number;
  source: "shop" | "pc" | "api";
  timeEdited: boolean;
  editReason: string | null;
  approvedAt: string | null;
  anomalies: Anomaly[];
}

/** KST 날짜 00:00 의 ISO */
const kstStart = (d: string) => new Date(`${d}T00:00:00+09:00`).toISOString();

/**
 * 작업일보 조회 (사용자 권한, RLS).
 * - 날짜 범위: 그 기간에 시작한 기록 + 그 전에 시작해 아직 안 끝난 기록(종료 누락을 놓치지 않게)
 * - moldId 를 주면 날짜 없이 그 금형의 기록 전부(금형 '작업실적' 탭)
 */
export async function getWorkLogs(
  companyId: string,
  opts: { from?: string; to?: string; moldId?: string; workerId?: string },
  workEnd: string,
): Promise<WorkLogRow[]> {
  const supabase = await createClient();
  const cols =
    "id,mold_task_id,mold_id,worker_id,equipment_id,started_at,ended_at,paused_minutes,work_minutes,result,defect_type_id,inspection_values,note,photo_paths,source,time_edited,edit_reason,approved_at";
  let rows: Record<string, unknown>[] = [];
  if (opts.moldId) {
    const { data } = await supabase.from("work_logs").select(cols).eq("company_id", companyId).eq("mold_id", opts.moldId).order("started_at", { ascending: false }).limit(1000);
    rows = data ?? [];
  } else {
    const from = kstStart(opts.from!);
    const to = kstStart(addDays(opts.to ?? opts.from!, 1));
    let q1 = supabase.from("work_logs").select(cols).eq("company_id", companyId).gte("started_at", from).lt("started_at", to);
    let q2 = supabase.from("work_logs").select(cols).eq("company_id", companyId).lt("started_at", from).is("ended_at", null);
    if (opts.workerId) {
      q1 = q1.eq("worker_id", opts.workerId);
      q2 = q2.eq("worker_id", opts.workerId);
    }
    const [{ data: a }, { data: b }] = await Promise.all([q1.order("started_at").limit(2000), q2.limit(200)]);
    rows = [...(b ?? []), ...(a ?? [])];
  }
  if (rows.length === 0) return [];

  const uniq = (k: string) => [...new Set(rows.map((r) => r[k] as string | null).filter((x): x is string => Boolean(x)))];
  const [{ data: workers }, { data: molds }, { data: tasks }, { data: equip }, { data: defects }] = await Promise.all([
    supabase.from("workers").select("id,name").eq("company_id", companyId).in("id", uniq("worker_id")),
    supabase.from("molds").select("id,mold_no").eq("company_id", companyId).in("id", uniq("mold_id")),
    supabase
      .from("mold_tasks")
      .select("id,process:processes(name),part:mold_parts(name,part_no)")
      .eq("company_id", companyId)
      .in("id", uniq("mold_task_id")),
    supabase.from("equipment").select("id,name").eq("company_id", companyId).in("id", uniq("equipment_id")),
    supabase.from("defect_types").select("id,name").eq("company_id", companyId),
  ]);
  const name = (list: { id: string; name: string }[] | null) => new Map((list ?? []).map((x) => [x.id, x.name]));
  const wN = name(workers as { id: string; name: string }[] | null);
  const eN = name(equip as { id: string; name: string }[] | null);
  const dN = name(defects as { id: string; name: string }[] | null);
  const mN = new Map((molds ?? []).map((m) => [m.id as string, m.mold_no as string]));
  const tN = new Map(
    (tasks ?? []).map((x) => {
      const p = x.process as unknown as { name: string } | null;
      const part = x.part as unknown as { name: string; part_no: string | null } | null;
      return [x.id as string, { process: p?.name ?? "", part: part ? [part.part_no, part.name].filter(Boolean).join(" ") : null }];
    }),
  );

  const anomalies = logAnomalies(
    rows.map((r) => ({
      id: r.id as string,
      workerId: r.worker_id as string,
      startedAt: r.started_at as string,
      endedAt: r.ended_at as string | null,
      timeEdited: r.time_edited as boolean,
    })),
    Date.now(),
    { workEnd },
  );

  return rows.map((r) => ({
    id: r.id as string,
    workerId: r.worker_id as string,
    workerName: wN.get(r.worker_id as string) ?? "",
    moldId: r.mold_id as string,
    moldNo: mN.get(r.mold_id as string) ?? "",
    taskId: r.mold_task_id as string,
    processName: tN.get(r.mold_task_id as string)?.process ?? "",
    partName: tN.get(r.mold_task_id as string)?.part ?? null,
    equipmentId: r.equipment_id as string | null,
    equipmentName: r.equipment_id ? (eN.get(r.equipment_id as string) ?? null) : null,
    startedAt: r.started_at as string,
    endedAt: r.ended_at as string | null,
    pausedMinutes: (r.paused_minutes as number) ?? 0,
    workMinutes: r.work_minutes as number | null,
    result: r.result as WorkResult | null,
    defectTypeId: r.defect_type_id as string | null,
    defectName: r.defect_type_id ? (dN.get(r.defect_type_id as string) ?? null) : null,
    inspectionValues: (r.inspection_values as number[]) ?? [],
    note: r.note as string | null,
    photoCount: ((r.photo_paths as string[]) ?? []).length,
    source: r.source as "shop" | "pc" | "api",
    timeEdited: r.time_edited as boolean,
    editReason: r.edit_reason as string | null,
    approvedAt: r.approved_at as string | null,
    anomalies: anomalies.get(r.id as string) ?? [],
  }));
}

/** 대리 입력용 선택지: 진행 중 금형과 그 공정 */
export async function getEntryOptions(companyId: string) {
  const supabase = await createClient();
  const { data: molds } = await supabase
    .from("molds")
    .select("id,mold_no,name")
    .eq("company_id", companyId)
    .not("status", "in", "(cancelled,delivered)")
    .order("mold_no", { ascending: false })
    .limit(300);
  const ids = (molds ?? []).map((m) => m.id as string);
  const tasks: { id: string; moldId: string; label: string; equipmentId: string | null; status: TaskStatus }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase
      .from("mold_tasks")
      .select("id,mold_id,seq,equipment_id,status,process:processes(name),part:mold_parts(name)")
      .eq("company_id", companyId)
      .in("mold_id", ids.slice(i, i + 100))
      .neq("status", "cancelled")
      .order("seq");
    for (const x of data ?? []) {
      const p = x.process as unknown as { name: string } | null;
      const part = x.part as unknown as { name: string } | null;
      tasks.push({ id: x.id, moldId: x.mold_id, label: [p?.name, part?.name].filter(Boolean).join(" · "), equipmentId: x.equipment_id, status: x.status });
    }
  }
  return { molds: (molds ?? []).map((m) => ({ id: m.id as string, label: `${m.mold_no} ${m.name ?? ""}`.trim() })), tasks };
}

export interface LogDetail {
  photos: { path: string; url: string }[];
  history: { at: string; who: string; action: string; fields: string[] }[];
}

/** 상세 패널: 사진(1시간 서명 주소)·변경 기록. 사용자가 그 기록을 볼 수 있는지(RLS) 먼저 확인 */
export async function getLogDetail(companyId: string, logId: string): Promise<LogDetail | null> {
  const supabase = await createClient();
  const { data: log } = await supabase.from("work_logs").select("id,photo_paths").eq("company_id", companyId).eq("id", logId).maybeSingle();
  if (!log) return null;
  const admin = createAdminClient();
  const paths = ((log.photo_paths as string[]) ?? []).filter((p) => p.startsWith(`${companyId}/`));
  const photos: { path: string; url: string }[] = [];
  if (paths.length) {
    const { data } = await admin.storage.from("work-photos").createSignedUrls(paths, 3600);
    for (const d of data ?? []) if (d.signedUrl && d.path) photos.push({ path: d.path, url: d.signedUrl });
  }
  const { data: audit } = await supabase
    .from("audit_logs")
    .select("at,user_id,action,changed_fields")
    .eq("company_id", companyId)
    .eq("table_name", "work_logs")
    .eq("row_id", logId)
    .order("at", { ascending: false })
    .limit(30);
  const userIds = [...new Set((audit ?? []).map((a) => a.user_id as string | null).filter((x): x is string => Boolean(x)))];
  const { data: profiles } = userIds.length ? await supabase.from("profiles").select("id,name,email").in("id", userIds) : { data: [] };
  const who = new Map((profiles ?? []).map((p) => [p.id as string, (p.name as string) || (p.email as string) || ""]));
  return {
    photos,
    history: (audit ?? []).map((a) => ({
      at: a.at as string,
      who: a.user_id ? (who.get(a.user_id as string) ?? "") : "",
      action: a.action as string,
      fields: Object.keys((a.changed_fields as Record<string, unknown>) ?? {}).filter((k) => !["updated_at", "created_at", "id", "company_id"].includes(k)),
    })),
  };
}
