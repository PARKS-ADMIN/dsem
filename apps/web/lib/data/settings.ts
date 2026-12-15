import "server-only";
import type { EquipmentRow } from "@/components/settings/equipment-editor";
import type { TemplateView } from "@/components/settings/template-editor";
import { createClient } from "@/lib/supabase/server";
import type { EquipmentType, MemberStatus, Role, Worker } from "@/lib/types";

type RateRow = { target_type: string; target_id: string | null; rate_per_hour: number; effective_from: string; created_at: string };

/** 가장 최근 임률만 남긴다 (적용 시작일 → 등록 시각 순) */
function latestRates(rows: RateRow[]) {
  const map = new Map<string, number>();
  const sorted = [...rows].sort((a, b) =>
    a.effective_from === b.effective_from ? b.created_at.localeCompare(a.created_at) : b.effective_from.localeCompare(a.effective_from),
  );
  for (const r of sorted) {
    const key = `${r.target_type}:${r.target_id ?? ""}`;
    if (!map.has(key)) map.set(key, Number(r.rate_per_hour));
  }
  return map;
}

export async function getRates(companyId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("labor_rates")
    .select("target_type,target_id,rate_per_hour,effective_from,created_at")
    .eq("company_id", companyId);
  return latestRates((data ?? []) as RateRow[]);
}

export async function getDefaultRate(companyId: string): Promise<number | null> {
  return (await getRates(companyId)).get("company:") ?? null;
}

export async function getEquipmentRows(companyId: string): Promise<EquipmentRow[]> {
  const supabase = await createClient();
  const [{ data }, rates] = await Promise.all([
    supabase.from("equipment").select("id,code,name,type,active,sort").eq("company_id", companyId).order("sort").order("created_at"),
    getRates(companyId),
  ]);
  return (data ?? []).map((e) => ({
    id: e.id as string,
    code: e.code as string,
    name: e.name as string,
    type: e.type as EquipmentType,
    active: e.active as boolean,
    rate: rates.get(`equipment:${e.id}`) ?? "",
  }));
}

export async function getTemplates(companyId: string): Promise<TemplateView[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("process_templates")
    .select("id,name,created_at,process_template_steps(id,seq,std_minutes,is_outsourced,process:processes(name))")
    .eq("company_id", companyId)
    .eq("active", true)
    .order("created_at")
    .order("name");
  type StepRow = { id: string; seq: number; std_minutes: number; is_outsourced: boolean; process: { name: string } | null };
  return (data ?? []).map((tp) => ({
    id: tp.id as string,
    name: tp.name as string,
    steps: ((tp.process_template_steps ?? []) as unknown as StepRow[])
      .sort((a, b) => a.seq - b.seq)
      .map((s) => ({
        id: s.id,
        processName: s.process?.name ?? "",
        hours: Math.round((s.std_minutes / 60) * 10) / 10,
        outsourced: s.is_outsourced,
      })),
  }));
}

export async function getWorkers(companyId: string): Promise<{ workers: Worker[]; withPin: string[] }> {
  const supabase = await createClient();
  const [{ data }, { data: pins }] = await Promise.all([
    supabase.from("workers").select("id,company_id,name,employee_no,user_id,active,sort").eq("company_id", companyId).order("active", { ascending: false }).order("sort").order("name"),
    supabase.rpc("workers_with_pin", { p_company_id: companyId }),
  ]);
  return { workers: (data ?? []) as Worker[], withPin: ((pins ?? []) as unknown as string[]).map(String) };
}

export interface MemberView {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  status: MemberStatus;
  createdAt: string;
}

export async function getMembers(companyId: string): Promise<MemberView[]> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("memberships")
    .select("id,user_id,role,status,created_at")
    .eq("company_id", companyId)
    .order("created_at");
  const ids = (rows ?? []).map((r) => r.user_id as string);
  const { data: profiles } = ids.length
    ? await supabase.from("profiles").select("id,name,email").in("id", ids)
    : { data: [] as { id: string; name: string; email: string | null }[] };
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    userId: r.user_id as string,
    name: (byId.get(r.user_id as string)?.name as string) || "(이름 없음)",
    email: (byId.get(r.user_id as string)?.email as string | null) ?? null,
    role: r.role as Role,
    status: r.status as MemberStatus,
    createdAt: r.created_at as string,
  }));
}

export async function getInvites(companyId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invites")
    .select("id,code,role,expires_at,used_count,max_uses")
    .eq("company_id", companyId)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(10);
  return (data ?? []) as { id: string; code: string; role: Role; expires_at: string; used_count: number; max_uses: number }[];
}

