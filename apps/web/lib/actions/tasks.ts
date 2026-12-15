"use server";
import { backSchedule } from "@mes/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { friendlyError, kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import { TASK_STATUSES, type ActionState, type TaskStatus } from "@/lib/types";

const date = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const rowSchema = z.object({
  id: z.string(),
  process_id: z.string().uuid(),
  part_id: z.string(),
  equipment_id: z.string(),
  /** 없으면 기존 담당을 그대로 둔다 */
  assignee_worker_id: z.string().optional(),
  planned_start: date,
  planned_end: date,
  planned_minutes: z.union([z.literal(""), z.number().int().min(0).max(1_000_000)]),
  status: z.enum(TASK_STATUSES as [TaskStatus, ...TaskStatus[]]),
  is_outsourced: z.boolean(),
  note: z.string().max(500),
});
export type TaskInput = z.infer<typeof rowSchema>;

async function save(moldId: string, rows: TaskInput[]): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_mold_tasks", {
    p_mold_id: moldId,
    p_rows: rows.map((r) => ({ ...r, id: r.id.startsWith("new-") ? "" : r.id })),
  });
  if (error) return { error: friendlyError(error) };
  await recalcMolds(ctx.company.id, [moldId]);
  refresh();
  return { ok: true, message: t("molds.tasks.saved", { n: Number(data ?? 0) }) };
}

/** S31 공정·일정 탭 [저장] */
export async function saveTasks(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const moldId = String(formData.get("mold_id") ?? "");
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("rows") ?? "[]"));
  } catch {
    return { error: t("common.inputCheck") };
  }
  const parsed = z.array(rowSchema).max(200).safeParse(raw);
  if (!parsed.success) {
    const p = parsed.error.issues[0]?.path ?? [];
    return { error: p.includes("process_id") ? t("templates.selectProcess") : t("common.inputCheck") };
  }
  return save(moldId, parsed.data);
}

export interface PlanPreview {
  error?: string;
  rows?: (TaskInput & { processName: string })[];
  forward?: boolean;
  finish?: string | null;
  late?: boolean;
}

/**
 * [템플릿으로 공정 만들기] 미리보기: 납기 역산 배치(10.6) + 설비 고르기(그 기간 부하가 가장 낮은 같은 종류 설비)
 */
export async function planFromTemplate(moldId: string, templateId: string): Promise<PlanPreview> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const supabase = await createClient();
  const [{ data: mold }, { data: tpl }, { data: equipment }] = await Promise.all([
    supabase.from("molds").select("id,due_date").eq("id", moldId).eq("company_id", ctx.company.id).maybeSingle(),
    supabase
      .from("process_templates")
      .select("id,process_template_steps(seq,process_id,default_equipment_type,std_minutes,gap_days,is_outsourced,process:processes(name))")
      .eq("id", templateId)
      .eq("company_id", ctx.company.id)
      .maybeSingle(),
    supabase.from("equipment").select("id,type,sort").eq("company_id", ctx.company.id).eq("active", true).order("sort"),
  ]);
  if (!mold || !tpl) return { error: t("common.unknownError") };
  if (!mold.due_date) return { error: t("molds.tasks.needDue") };

  type Step = { seq: number; process_id: string; default_equipment_type: string | null; std_minutes: number; gap_days: number; is_outsourced: boolean; process: { name: string } | null };
  const steps = ((tpl.process_template_steps ?? []) as unknown as Step[]).sort((a, b) => a.seq - b.seq);
  if (steps.length === 0) return { error: t("molds.tasks.emptyTemplate") };

  const cal = calendarOf(ctx.company);
  const today = kstToday();
  const plan = backSchedule(
    steps.map((s, i) => ({ key: String(i), minutes: s.std_minutes, gapDays: Number(s.gap_days) })),
    mold.due_date,
    today,
    cal,
    ctx.company.due_buffer_days ?? 2,
  );

  // 설비별 이미 잡힌 계획시간 (그 기간과 겹치는 공정)
  const from = plan.steps[0]?.start ?? today;
  const to = plan.steps[plan.steps.length - 1]?.end ?? today;
  const { data: busy } = await supabase
    .from("mold_tasks")
    .select("equipment_id,planned_minutes,planned_start,planned_end")
    .eq("company_id", ctx.company.id)
    .not("equipment_id", "is", null)
    .not("status", "in", "(done,cancelled)")
    .lte("planned_start", to)
    .gte("planned_end", from);
  const load = new Map<string, number>();
  const loadIn = (eq: string, s: string, e: string) =>
    (busy ?? [])
      .filter((b) => b.equipment_id === eq && b.planned_start <= e && b.planned_end >= s)
      .reduce((sum, b) => sum + (b.planned_minutes ?? 0), 0) + (load.get(eq) ?? 0);

  const rows = steps.map((s, i) => {
    const p = plan.steps[i];
    let equipmentId = "";
    if (s.default_equipment_type && !s.is_outsourced) {
      const candidates = (equipment ?? []).filter((e) => e.type === s.default_equipment_type);
      let best: { id: string; l: number } | null = null;
      for (const c of candidates) {
        const l = loadIn(c.id, p.start, p.end);
        if (!best || l < best.l) best = { id: c.id, l };
      }
      if (best) {
        equipmentId = best.id;
        load.set(best.id, (load.get(best.id) ?? 0) + s.std_minutes);
      }
    }
    return {
      id: `new-${i}`,
      process_id: s.process_id,
      processName: s.process?.name ?? "",
      part_id: "",
      equipment_id: equipmentId,
      planned_start: p.start,
      planned_end: p.end,
      planned_minutes: s.std_minutes,
      status: "waiting" as const,
      is_outsourced: s.is_outsourced,
      note: "",
    };
  });
  return { rows, forward: plan.forward, finish: plan.finish, late: plan.late };
}

/** 미리보기 [적용]: 기존 공정 뒤에 붙이거나(append) 바꾼다(replace) */
export async function applyPlan(moldId: string, existing: TaskInput[], planned: TaskInput[], mode: "append" | "replace"): Promise<ActionState> {
  const parsed = z.array(rowSchema).max(200).safeParse(mode === "append" ? [...existing, ...planned] : planned);
  if (!parsed.success) return { error: t("common.inputCheck") };
  return save(moldId, parsed.data);
}
