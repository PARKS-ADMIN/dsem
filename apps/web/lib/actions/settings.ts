"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getContext, requireMember } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { EQUIPMENT_TYPES, ROLES, type ActionState, type EquipmentType, type MemberStatus, type Role } from "@/lib/types";

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

function friendly(err: { message?: string; code?: string } | null): string {
  if (!err) return t("common.unknownError");
  // DB 함수에서 일부러 보낸 한국어 메시지는 그대로 보여준다
  if (err.message && /[가-힣]/.test(err.message)) return err.message;
  if (err.code === "42501") return t("common.noPermission");
  if (err.code === "23505") return "이미 같은 값이 있습니다.";
  return t("common.unknownError");
}

/* ───────── 회사 만들기 / 회사 정보 ───────── */

export async function createCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "회사명을 입력하세요." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_company", { p_name: name });
  if (error) return { error: friendly(error) };
  redirect("/onboarding?step=1");
}

const companySchema = z.object({
  name: z.string().trim().min(1, "회사명을 입력하세요."),
  biz_no: z.string().trim().max(20).optional(),
  mold_no_prefix: z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, "금형번호 앞글자는 영문·숫자 1~6자입니다."),
  work_start: z.string().regex(timeRe, "시각 형식이 맞지 않습니다."),
  work_end: z.string().regex(timeRe, "시각 형식이 맞지 않습니다."),
  lunch_start: z.string().regex(timeRe, "시각 형식이 맞지 않습니다."),
  lunch_end: z.string().regex(timeRe, "시각 형식이 맞지 않습니다."),
  work_days: z.array(z.coerce.number().int().min(1).max(7)).min(1, "근무 요일을 하나 이상 고르세요."),
  target_ratio: z.coerce.number().min(1).max(200),
  default_rate: z.coerce.number().int().min(0).max(10_000_000),
});

export async function saveCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin"], allowOnboarding: true });
  const parsed = companySchema.safeParse({
    name: formData.get("name"),
    biz_no: formData.get("biz_no") ?? undefined,
    mold_no_prefix: formData.get("mold_no_prefix"),
    work_start: formData.get("work_start"),
    work_end: formData.get("work_end"),
    lunch_start: formData.get("lunch_start"),
    lunch_end: formData.get("lunch_end"),
    work_days: formData.getAll("work_days"),
    target_ratio: formData.get("target_ratio"),
    default_rate: formData.get("default_rate"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("common.unknownError") };
  const v = parsed.data;
  if (v.work_end <= v.work_start) return { error: "근무 종료가 시작보다 늦어야 합니다." };
  if (v.lunch_end < v.lunch_start) return { error: "점심 종료가 시작보다 늦어야 합니다." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("companies")
    .update({
      name: v.name,
      biz_no: v.biz_no || null,
      mold_no_prefix: v.mold_no_prefix.toUpperCase(),
      work_start: v.work_start,
      work_end: v.work_end,
      lunch_start: v.lunch_start,
      lunch_end: v.lunch_end,
      work_days: [...new Set(v.work_days)].sort(),
      target_cost_ratio: Math.round(v.target_ratio * 10) / 1000,
    })
    .eq("id", ctx.company.id);
  if (error) return { error: friendly(error) };

  // 회사 기본 임률: 바뀐 경우에만 오늘부터 새 이력 추가 (과거 원가는 그대로)
  const { data: lastRate } = await supabase
    .from("labor_rates")
    .select("rate_per_hour")
    .eq("company_id", ctx.company.id)
    .eq("target_type", "company")
    .order("effective_from", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!lastRate || Number(lastRate.rate_per_hour) !== v.default_rate) {
    const { error: rateErr } = await supabase
      .from("labor_rates")
      .insert({ company_id: ctx.company.id, target_type: "company", rate_per_hour: v.default_rate });
    if (rateErr) return { error: friendly(rateErr) };
  }

  refresh();
  return { ok: true, message: t("common.saved") };
}

/* ───────── 설비 ───────── */

const equipmentRowSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  name: z.string().trim().max(60),
  type: z.enum(EQUIPMENT_TYPES.map((e) => e.value) as [EquipmentType, ...EquipmentType[]]),
  // 빈칸("")은 '회사 기본 임률 사용' 이라는 뜻이라 0 으로 바꾸면 안 된다
  rate: z.union([z.literal(""), z.number().int().min(0).max(10_000_000)]).optional(),
  active: z.boolean().default(true),
});

export async function saveEquipment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"], allowOnboarding: true });
  let rows: z.infer<typeof equipmentRowSchema>[];
  try {
    rows = z.array(equipmentRowSchema).parse(JSON.parse(String(formData.get("rows") ?? "[]")));
  } catch {
    return { error: "입력값을 확인해 주세요." };
  }
  rows = rows.filter((r) => r.name.length > 0);

  const supabase = await createClient();
  const { data: existing } = await supabase.from("equipment").select("id,code,type").eq("company_id", ctx.company.id);
  const usedCodes = new Set((existing ?? []).map((e) => e.code as string));

  const nextCode = (type: EquipmentType) => {
    const prefix = EQUIPMENT_TYPES.find((e) => e.value === type)?.prefix ?? "ETC";
    for (let n = 1; n < 1000; n++) {
      const code = `${prefix}-${String(n).padStart(2, "0")}`;
      if (!usedCodes.has(code)) {
        usedCodes.add(code);
        return code;
      }
    }
    return `${prefix}-${Date.now()}`;
  };

  for (const [i, r] of rows.entries()) {
    let id = r.id || undefined;
    if (id) {
      const { error } = await supabase
        .from("equipment")
        .update({ name: r.name, type: r.type, active: r.active, sort: i })
        .eq("id", id)
        .eq("company_id", ctx.company.id);
      if (error) return { error: friendly(error) };
    } else {
      const { data, error } = await supabase
        .from("equipment")
        .insert({ company_id: ctx.company.id, code: nextCode(r.type), name: r.name, type: r.type, sort: i })
        .select("id")
        .single();
      if (error) return { error: friendly(error) };
      id = data.id as string;
    }

    if (r.rate !== "" && r.rate !== undefined) {
      const { data: last } = await supabase
        .from("labor_rates")
        .select("rate_per_hour")
        .eq("company_id", ctx.company.id)
        .eq("target_type", "equipment")
        .eq("target_id", id)
        .order("effective_from", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!last || Number(last.rate_per_hour) !== r.rate) {
        const { error } = await supabase
          .from("labor_rates")
          .insert({ company_id: ctx.company.id, target_type: "equipment", target_id: id, rate_per_hour: r.rate });
        if (error) return { error: friendly(error) };
      }
    }
  }

  refresh();
  return { ok: true, message: t("common.saved") };
}

/* ───────── 공정 템플릿 표준시간 ───────── */

export async function saveTemplateSteps(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"], allowOnboarding: true });
  let steps: { id: string; hours: number; outsourced: boolean }[];
  try {
    steps = z
      .array(z.object({ id: z.string().uuid(), hours: z.coerce.number().min(0).max(2000), outsourced: z.boolean() }))
      .parse(JSON.parse(String(formData.get("steps") ?? "[]")));
  } catch {
    return { error: "표준시간은 0 이상 숫자로 입력하세요." };
  }
  const supabase = await createClient();
  for (const s of steps) {
    const { error } = await supabase
      .from("process_template_steps")
      .update({ std_minutes: Math.round(s.hours * 60), is_outsourced: s.outsourced })
      .eq("id", s.id)
      .eq("company_id", ctx.company.id);
    if (error) return { error: friendly(error) };
  }
  refresh();
  return { ok: true, message: t("common.saved") };
}

/* ───────── 초대코드 ───────── */

export async function createInvite(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin"], allowOnboarding: true });
  const role = String(formData.get("role") ?? "worker") as Role;
  if (!ROLES.includes(role)) return { error: t("common.unknownError") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_invite", { p_company_id: ctx.company.id, p_role: role, p_days: 7 });
  if (error) return { error: friendly(error) };
  refresh();
  return { ok: true, value: data as string };
}

/* ───────── 현장 작업자·PIN ───────── */

export async function addWorker(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"], allowOnboarding: true });
  const name = String(formData.get("name") ?? "").trim();
  const employeeNo = String(formData.get("employee_no") ?? "").trim();
  const pin = String(formData.get("pin") ?? "").trim();
  if (!name) return { error: "이름을 입력하세요." };
  if (pin && !/^\d{4}$/.test(pin)) return { error: "PIN은 숫자 4자리입니다." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workers")
    .insert({ company_id: ctx.company.id, name, employee_no: employeeNo || null })
    .select("id")
    .single();
  if (error) return { error: friendly(error) };
  if (pin) {
    const { error: pinErr } = await supabase.rpc("set_worker_pin", { p_worker_id: data.id, p_pin: pin });
    if (pinErr) return { error: friendly(pinErr) };
  }
  refresh();
  return { ok: true, message: `${name} 작업자를 추가했습니다.` };
}

export async function resetWorkerPin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin", "manager"], allowOnboarding: true });
  const workerId = String(formData.get("worker_id") ?? "");
  const pin = String(formData.get("pin") ?? "").trim();
  if (!/^\d{4}$/.test(pin)) return { error: "PIN은 숫자 4자리입니다." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_worker_pin", { p_worker_id: workerId, p_pin: pin });
  if (error) return { error: friendly(error) };
  refresh();
  return { ok: true, message: "PIN을 바꿨습니다." };
}

export async function toggleWorker(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin", "manager"], allowOnboarding: true });
  const supabase = await createClient();
  await supabase
    .from("workers")
    .update({ active: formData.get("active") === "true" })
    .eq("id", String(formData.get("worker_id")))
    .eq("company_id", ctx.company.id);
  refresh();
}

/* ───────── 설정 마법사 끝 ───────── */

export async function finishOnboarding(): Promise<void> {
  const ctx = await requireMember({ roles: ["admin"], allowOnboarding: true });
  const supabase = await createClient();
  await supabase.from("companies").update({ onboarding_done: true }).eq("id", ctx.company.id);
  redirect("/");
}

/* ───────── 사용자 승인·역할 ───────── */

export async function setMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireMember({ roles: ["admin"] });
  const id = String(formData.get("membership_id") ?? "");
  const role = String(formData.get("role") ?? "") as Role;
  const status = String(formData.get("status") ?? "") as MemberStatus;
  if (!ROLES.includes(role) || !["active", "rejected", "disabled"].includes(status)) return { error: t("common.unknownError") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_member", { p_membership_id: id, p_role: role, p_status: status });
  if (error) return { error: friendly(error) };
  refresh();
  return { ok: true, message: t("common.saved") };
}

/* ───────── 회사 전환·알림 ───────── */

export async function switchCompany(formData: FormData): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("switch_company", { p_company_id: String(formData.get("company_id") ?? "") });
  redirect("/");
}

export async function markAllNotificationsRead(): Promise<void> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", ctx.userId).is("read_at", null);
  refresh();
}

/* ───────── 초대코드로 합류 (/start) ───────── */

export async function joinCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) return { error: t("auth.codeRequired") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("join_company", { p_code: code });
  if (error) return { error: t("start.joinError") };
  redirect("/pending");
}
