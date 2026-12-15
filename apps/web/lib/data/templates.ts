import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DieType, EquipmentType } from "@/lib/types";

export interface TemplateStep {
  id: string;
  process_id: string;
  default_equipment_type: EquipmentType | "";
  hours: number | "";
  gap_days: number | "";
  is_outsourced: boolean;
}
export interface TemplateFull {
  id: string;
  name: string;
  die_type: DieType;
  steps: TemplateStep[];
}
export interface ProcessOption {
  id: string;
  name: string;
  default_equipment_type: EquipmentType | null;
  is_outsourced_default: boolean;
}

/** S33 공정 템플릿 전체 (사용 중인 것만) */
export async function getTemplatesFull(companyId: string): Promise<TemplateFull[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("process_templates")
    .select("id,name,die_type,created_at,process_template_steps(id,seq,process_id,default_equipment_type,std_minutes,gap_days,is_outsourced)")
    .eq("company_id", companyId)
    .eq("active", true)
    .order("created_at")
    .order("name");
  type Row = { id: string; seq: number; process_id: string; default_equipment_type: EquipmentType | null; std_minutes: number; gap_days: number; is_outsourced: boolean };
  return (data ?? []).map((tp) => ({
    id: tp.id as string,
    name: tp.name as string,
    die_type: tp.die_type as DieType,
    steps: ((tp.process_template_steps ?? []) as unknown as Row[])
      .sort((a, b) => a.seq - b.seq)
      .map((s) => ({
        id: s.id,
        process_id: s.process_id,
        default_equipment_type: s.default_equipment_type ?? "",
        hours: Math.round((s.std_minutes / 60) * 10) / 10,
        gap_days: Number(s.gap_days),
        is_outsourced: s.is_outsourced,
      })),
  }));
}

export async function getProcessOptions(companyId: string): Promise<ProcessOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("processes")
    .select("id,name,default_equipment_type,is_outsourced_default")
    .eq("company_id", companyId)
    .eq("active", true)
    .order("sort");
  return (data ?? []) as ProcessOption[];
}
