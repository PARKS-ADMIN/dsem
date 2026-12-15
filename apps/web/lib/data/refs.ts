import "server-only";
import { createClient } from "@/lib/supabase/server";

type Option = { id: string; name: string };

/** 작업자·설비·불량유형 선택지 (사용 중인 것) */
export async function getLogRefs(companyId: string): Promise<{ workers: Option[]; equipment: Option[]; defectTypes: Option[] }> {
  const supabase = await createClient();
  const [{ data: workers }, { data: equipment }, { data: defectTypes }] = await Promise.all([
    supabase.from("workers").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("name"),
    supabase.from("equipment").select("id,name").eq("company_id", companyId).eq("active", true).order("sort").order("code"),
    supabase.from("defect_types").select("id,name").eq("company_id", companyId).eq("active", true).order("sort"),
  ]);
  return { workers: (workers ?? []) as Option[], equipment: (equipment ?? []) as Option[], defectTypes: (defectTypes ?? []) as Option[] };
}
