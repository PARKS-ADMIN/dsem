"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { DIE_TYPES, type ActionState, type DieType, type EquipmentType, EQUIPMENT_TYPES } from "@/lib/types";

const num = z.union([z.literal(""), z.number().min(0).max(100000)]);
const schema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  die_type: z.enum(DIE_TYPES as [DieType, ...DieType[]]),
  steps: z
    .array(
      z.object({
        id: z.string(),
        process_id: z.string().uuid(),
        default_equipment_type: z.union([z.literal(""), z.enum(EQUIPMENT_TYPES.map((e) => e.value) as [EquipmentType, ...EquipmentType[]])]),
        hours: num,
        gap_days: num,
        is_outsourced: z.boolean(),
      }),
    )
    .max(100),
});

/** S33 템플릿 저장 (이름·금형종류·단계 순서/시간/간격/외주) */
export async function saveTemplate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin", "manager"] });
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: t("common.inputCheck") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const p = parsed.error.issues[0]?.path ?? [];
    return { error: p.includes("process_id") ? t("templates.selectProcess") : p[0] === "name" ? t("templates.name") : t("common.inputCheck") };
  }
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_template", {
    p_template_id: v.id,
    p_name: v.name,
    p_die_type: v.die_type,
    p_steps: v.steps.map((s) => ({
      id: s.id.startsWith("new-") ? "" : s.id,
      process_id: s.process_id,
      default_equipment_type: s.default_equipment_type,
      std_minutes: Math.round((s.hours === "" ? 0 : s.hours) * 60),
      gap_days: s.gap_days === "" ? 0 : s.gap_days,
      is_outsourced: s.is_outsourced,
    })),
  });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("templates.saved") };
}

/** [+ 템플릿] 빈 템플릿 만들기 */
export async function createTemplate(): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  const { data } = await supabase
    .from("process_templates")
    .insert({ company_id: ctx.company.id, name: t("templates.newName"), die_type: "other" })
    .select("id")
    .single();
  redirect(data ? `/settings/templates?t=${data.id}` : "/settings/templates");
}

/** [복제] */
export async function copyTemplate(formData: FormData): Promise<void> {
  await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  const name = String(formData.get("name") ?? "");
  const { data } = await supabase.rpc("copy_template", { p_template_id: String(formData.get("id")), p_name: t("templates.copyName", { name }) });
  redirect(data ? `/settings/templates?t=${data as string}` : "/settings/templates");
}

/** [사용 안 함] — 지우지 않고 목록에서만 뺀다 */
export async function deactivateTemplate(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  await supabase.from("process_templates").update({ active: false }).eq("id", String(formData.get("id"))).eq("company_id", ctx.company.id);
  redirect("/settings/templates?off=1");
}
