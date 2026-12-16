"use server";
import { moldStatusForStage, workMinutes } from "@mes/core";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getMoldOpenTasks, searchShopMolds, type MoldHit, type ShopTask } from "@/lib/data/shop";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recalcMolds } from "@/lib/metrics";
import {
  KIOSK_COOKIE,
  KIOSK_WORKER_COOKIE,
  KIOSK_WORKER_HOURS,
  cookieBase,
  getKioskDevice,
  getShopActor,
  hashToken,
  newKioskToken,
  workerCookieValue,
  type ShopCompany,
} from "@/lib/shop/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { ActionState, WorkResult } from "@/lib/types";

type Result = { ok?: boolean; error?: string };
const PHOTO_BUCKET = "work-photos";
const MAX_PHOTOS = 5;

/* ═════════════ 현장 단말 등록 (설정 › 현장 단말, 관리자) ═════════════ */

export async function registerKiosk(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin"] });
  const name = String(formData.get("name") ?? "").trim().slice(0, 50);
  if (!name) return { error: t("kiosk.nameRequired") };
  const token = newKioskToken();
  const supabase = await createClient();
  const { error } = await supabase
    .from("kiosk_devices")
    .insert({ company_id: ctx.company.id, name, token_hash: hashToken(token), registered_by: ctx.userId });
  if (error) return { error: friendlyError(error) };
  const jar = await cookies();
  // 브라우저가 허용하는 가장 긴 기간(400일). 해제는 관리자가 목록에서 [해제]
  jar.set(KIOSK_COOKIE, token, { ...cookieBase, maxAge: 400 * 24 * 3600 });
  jar.delete(KIOSK_WORKER_COOKIE);
  refresh();
  return { ok: true, message: t("kiosk.registered", { name }) };
}

export async function revokeKiosk(formData: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin"] });
  const id = String(formData.get("id") ?? "");
  const supabase = await createClient();
  await supabase.from("kiosk_devices").update({ active: false }).eq("id", id).eq("company_id", ctx.company.id);
  const here = await getKioskDevice();
  if (here?.id === id) {
    const jar = await cookies();
    jar.delete(KIOSK_COOKIE);
    jar.delete(KIOSK_WORKER_COOKIE);
  }
  refresh();
}

/** 작업자 명단 ↔ 개인 계정 연결 (설정 › 작업자) */
export async function linkWorkerAccount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const workerId = String(formData.get("worker_id") ?? "");
  const userId = String(formData.get("user_id") ?? "");
  const supabase = await createClient();
  if (userId) {
    const { data: m } = await supabase
      .from("memberships")
      .select("id")
      .eq("company_id", ctx.company.id)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (!m) return { error: t("common.noPermission") };
  }
  const { error } = await supabase
    .from("workers")
    .update({ user_id: userId || null })
    .eq("id", workerId)
    .eq("company_id", ctx.company.id);
  if (error) return { error: error.code === "23505" ? t("kiosk.accountTaken") : friendlyError(error) };
  refresh();
  return { ok: true, message: userId ? t("kiosk.linked") : t("kiosk.unlinked") };
}

/* ═════════════ 단말: 작업자 선택 + PIN ═════════════ */

export async function kioskLogin(workerId: string, pin: string): Promise<{ result: "ok" | "wrong" | "locked" | "no_pin" | "no_device" }> {
  const device = await getKioskDevice();
  if (!device) return { result: "no_device" };
  if (!z.string().uuid().safeParse(workerId).success || !/^\d{4}$/.test(pin)) return { result: "wrong" };
  const { data, error } = await createAdminClient().rpc("verify_worker_pin", {
    p_company_id: device.company_id,
    p_worker_id: workerId,
    p_pin: pin,
  });
  if (error) return { result: "wrong" };
  const result = data as "ok" | "wrong" | "locked" | "no_pin";
  if (result === "ok") {
    const jar = await cookies();
    jar.set(KIOSK_WORKER_COOKIE, workerCookieValue(device.id, workerId), { ...cookieBase, maxAge: KIOSK_WORKER_HOURS * 3600 });
    refresh();
  }
  return { result };
}

export async function kioskSwitchWorker(): Promise<void> {
  const jar = await cookies();
  jar.delete(KIOSK_WORKER_COOKIE);
  refresh();
}

/* ═════════════ 작업 시작·일시정지·종료 (S40~S41) ═════════════ */

type LogRow = { id: string; mold_task_id: string; mold_id: string; started_at: string; ended_at: string | null; client_event_id?: string | null };

/**
 * 기록 시각. 기기에 임시 저장했다가 나중에 보낸 기록(F2-7)은 누른 시각(at)을 쓴다.
 * 48시간보다 오래됐거나 미래면 지금 시각.
 */
function eventTime(at?: string | null): string {
  const now = Date.now();
  const v = at ? Date.parse(at) : NaN;
  if (Number.isFinite(v) && v <= now + 2 * 60_000 && v >= now - 48 * 3600_000) return new Date(Math.min(v, now)).toISOString();
  return new Date(now).toISOString();
}
const atSchema = z.string().datetime({ offset: true }).optional();

async function openLogOf(companyId: string, workerId: string): Promise<LogRow | null> {
  const { data } = await createAdminClient()
    .from("work_logs")
    .select("id,mold_task_id,mold_id,started_at,ended_at,client_event_id")
    .eq("company_id", companyId)
    .eq("worker_id", workerId)
    .is("ended_at", null)
    .maybeSingle();
  return (data as LogRow | null) ?? null;
}

/** 일시정지를 닫고 합계(분)를 돌려준다 */
async function closePauses(companyId: string, logId: string, at: string): Promise<number> {
  const db = createAdminClient();
  await db.from("work_log_pauses").update({ resumed_at: at }).eq("company_id", companyId).eq("work_log_id", logId).is("resumed_at", null);
  const { data } = await db.from("work_log_pauses").select("paused_at,resumed_at").eq("company_id", companyId).eq("work_log_id", logId);
  let sum = 0;
  for (const p of data ?? []) {
    // 시각 수정으로 범위 밖이 된 일시정지는 겹치는 부분만 센다
    const s = Date.parse(p.paused_at);
    const e = Date.parse(p.resumed_at ?? at);
    if (e > s) sum += (e - s) / 60_000;
  }
  return Math.round(sum);
}

/** 작업 공정 상태: 정상 완료면 '완료', 아니면 '진행 중' 유지 (PRD S41) */
async function setTaskStatusAfter(companyId: string, taskId: string, result: WorkResult) {
  const db = createAdminClient();
  await db
    .from("mold_tasks")
    .update({ status: result === "done" ? "done" : "in_progress" })
    .eq("company_id", companyId)
    .eq("id", taskId)
    .neq("status", "cancelled");
}

async function closeLog(
  company: ShopCompany,
  log: LogRow,
  fields: {
    endedAt: string;
    startedAt?: string;
    result: WorkResult;
    defectTypeId?: string | null;
    inspectionValues?: number[];
    note?: string | null;
    photoPaths?: string[];
    timeEdited?: boolean;
    editReason?: string | null;
  },
): Promise<Result> {
  const db = createAdminClient();
  const paused = await closePauses(company.id, log.id, fields.endedAt);
  const startedAt = fields.startedAt ?? log.started_at;
  const minutes = workMinutes(startedAt, fields.endedAt, calendarOf(company), paused);
  const { error } = await db
    .from("work_logs")
    .update({
      started_at: startedAt,
      ended_at: fields.endedAt,
      paused_minutes: paused,
      work_minutes: minutes,
      result: fields.result,
      defect_type_id: fields.defectTypeId ?? null,
      inspection_values: fields.inspectionValues ?? [],
      note: fields.note || null,
      photo_paths: fields.photoPaths ?? [],
      time_edited: fields.timeEdited ?? false,
      edit_reason: fields.editReason || null,
    })
    .eq("company_id", company.id)
    .eq("id", log.id)
    .is("ended_at", null);
  if (error) return { error: friendlyError(error) };
  await setTaskStatusAfter(company.id, log.mold_task_id, fields.result);
  return { ok: true };
}

/**
 * 작업을 시작하면 금형 상태를 그 공정 단계로 바꾼다 (설계·가공·열처리·조립·T/O·수정, D-024).
 * 완료·납품·취소된 금형과 소재·검사·납품 단계 공정은 건드리지 않는다.
 */
async function advanceMoldStatus(companyId: string, moldId: string, taskId: string) {
  const db = createAdminClient();
  const { data } = await db.from("mold_tasks").select("process:processes(stage)").eq("company_id", companyId).eq("id", taskId).maybeSingle();
  const stage = (data?.process as unknown as { stage: string } | null)?.stage;
  const next = stage ? moldStatusForStage(stage) : null;
  if (!next) return;
  await db
    .from("molds")
    .update({ status: next })
    .eq("company_id", companyId)
    .eq("id", moldId)
    .not("status", "in", "(done,delivered,cancelled)")
    .neq("status", next);
}

const startSchema = z.object({
  taskId: z.string().uuid(),
  equipmentId: z.string().uuid().nullable(),
  clientEventId: z.string().uuid(),
  closeOpen: z.boolean(),
  at: atSchema,
});

/**
 * [시작] → [예]. 진행 중 작업이 있으면 closeOpen=true 일 때만 그것을 '일부 진행'으로 끝내고 시작한다.
 * clientEventId 가 같으면 한 번만 기록한다 (네트워크 재전송 대비).
 */
export async function startWork(input: z.infer<typeof startSchema>): Promise<Result & { needClose?: boolean }> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { error: t("common.inputCheck") };
  const { taskId, equipmentId, clientEventId, closeOpen } = parsed.data;
  const { actor, company } = who;
  const db = createAdminClient();

  const { data: dup } = await db.from("work_logs").select("id").eq("company_id", company.id).eq("client_event_id", clientEventId).maybeSingle();
  if (dup) return { ok: true };

  const { data: task } = await db
    .from("mold_tasks")
    .select("id,mold_id,status,equipment_id")
    .eq("company_id", company.id)
    .eq("id", taskId)
    .maybeSingle();
  if (!task || task.status === "done" || task.status === "cancelled") return { error: t("shop.taskClosed") };
  if (equipmentId) {
    const { data: eq } = await db.from("equipment").select("id").eq("company_id", company.id).eq("id", equipmentId).eq("active", true).maybeSingle();
    if (!eq) return { error: t("common.inputCheck") };
  }

  const now = eventTime(parsed.data.at);
  const open = await openLogOf(company.id, actor.workerId);
  const touched = [task.mold_id as string];
  if (open) {
    if (open.mold_task_id === taskId) return { ok: true };
    if (!closeOpen) return { needClose: true };
    const closeAt = Date.parse(now) < Date.parse(open.started_at) ? open.started_at : now;
    const r = await closeLog(company, open, { endedAt: closeAt, result: "partial" });
    if (r.error) return r;
    touched.push(open.mold_id);
  }

  const { error } = await db.from("work_logs").insert({
    company_id: company.id,
    mold_task_id: taskId,
    mold_id: task.mold_id,
    worker_id: actor.workerId,
    equipment_id: equipmentId,
    started_at: now,
    source: "shop",
    client_event_id: clientEventId,
    created_by: null,
  });
  if (error) {
    if (error.code === "23505") {
      // 같은 요청이 먼저 들어갔거나(재전송), 다른 기기에서 막 시작함
      const again = await openLogOf(company.id, actor.workerId);
      if (again?.mold_task_id === taskId) return { ok: true };
      return { error: t("shop.alreadyRunning") };
    }
    return { error: friendlyError(error) };
  }
  await db.from("mold_tasks").update({ status: "in_progress" }).eq("company_id", company.id).eq("id", taskId);
  await advanceMoldStatus(company.id, task.mold_id as string, taskId);
  await recalcMolds(company.id, touched);
  refresh();
  return { ok: true };
}

const logIdSchema = z.string().uuid();

/** 기록 찾기: 작업일보 id, 또는 (기기에 임시 저장된 시작이면) 시작 때 만든 clientEventId */
export type LogRef = { logId?: string | null; startEventId?: string | null; at?: string };

export async function pauseWork(ref: string | LogRef): Promise<Result> {
  return togglePause(typeof ref === "string" ? { logId: ref } : ref, true);
}

export async function resumeWork(ref: string | LogRef): Promise<Result> {
  return togglePause(typeof ref === "string" ? { logId: ref } : ref, false);
}

function matches(log: LogRow, ref: LogRef) {
  return (ref.logId && log.id === ref.logId) || (ref.startEventId && log.client_event_id === ref.startEventId);
}

async function togglePause(ref: LogRef, pause: boolean): Promise<Result> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  if ((ref.logId && !logIdSchema.safeParse(ref.logId).success) || (ref.startEventId && !logIdSchema.safeParse(ref.startEventId).success)) {
    return { error: t("common.inputCheck") };
  }
  const { actor, company } = who;
  const open = await openLogOf(company.id, actor.workerId);
  // 나중에 보낸 기록인데 그 작업이 이미 끝났으면 건너뛴다
  if (!open || !matches(open, ref)) return ref.at ? { ok: true } : { error: t("shop.noOpenLog") };
  const logId = open.id;
  const db = createAdminClient();
  const now = eventTime(ref.at);
  if (pause) {
    const { error } = await db.from("work_log_pauses").insert({ company_id: company.id, work_log_id: logId, paused_at: now });
    if (error && error.code !== "23505") return { error: friendlyError(error) };
  } else {
    await db.from("work_log_pauses").update({ resumed_at: now }).eq("company_id", company.id).eq("work_log_id", logId).is("resumed_at", null);
  }
  await db
    .from("mold_tasks")
    .update({ status: pause ? "paused" : "in_progress" })
    .eq("company_id", company.id)
    .eq("id", open.mold_task_id)
    .in("status", ["waiting", "in_progress", "paused"]);
  refresh();
  return { ok: true };
}

const finishSchema = z
  .object({
    logId: z.string().uuid().nullable(),
    /** 기기에 임시 저장된 시작이면 그 clientEventId 로 찾는다 */
    startEventId: z.string().uuid().nullable().optional(),
    /** 나중에 보낸 종료면 누른 시각 */
    at: atSchema,
    result: z.enum(["done", "partial", "defect"]),
    defectTypeId: z.string().uuid().nullable(),
    inspectionValues: z.array(z.number().finite()).max(20),
    note: z.string().trim().max(1000),
    photoPaths: z.array(z.string().max(300)).max(MAX_PHOTOS),
    /** 시각 수정: 둘 다 ISO 문자열이고 사유가 있어야 한다 */
    editedStart: z.string().datetime({ offset: true }).nullable(),
    editedEnd: z.string().datetime({ offset: true }).nullable(),
    editReason: z.string().trim().max(200),
  })
  .refine((v) => v.result !== "defect" || v.defectTypeId, { message: "defect" });

/** S41 [저장] */
export async function finishWork(input: z.infer<typeof finishSchema>): Promise<Result> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  const parsed = finishSchema.safeParse(input);
  if (!parsed.success) {
    const defect = parsed.error.issues.some((i) => i.message === "defect");
    return { error: defect ? t("shop.finish.pickDefect") : t("common.inputCheck") };
  }
  const v = parsed.data;
  const { actor, company } = who;
  const db = createAdminClient();

  if (!v.logId && !v.startEventId) return { error: t("common.inputCheck") };
  let q = db.from("work_logs").select("id,mold_task_id,mold_id,started_at,ended_at").eq("company_id", company.id).eq("worker_id", actor.workerId);
  q = v.logId ? q.eq("id", v.logId) : q.eq("client_event_id", v.startEventId!);
  const { data: log } = await q.maybeSingle();
  if (!log) return { error: t("shop.noOpenLog") };
  if (log.ended_at) return { ok: true }; // 이미 저장됨 (두 번 누름·재전송)

  const now = Date.now();
  const edited = Boolean(v.editedStart || v.editedEnd);
  const startedAt = v.editedStart ?? log.started_at;
  let endedAt = v.editedEnd ?? eventTime(v.at);
  if (!edited && Date.parse(endedAt) < Date.parse(startedAt)) endedAt = startedAt;
  if (edited) {
    if (!v.editReason) return { error: t("shop.finish.reasonRequired") };
    if (Date.parse(endedAt) < Date.parse(startedAt)) return { error: t("shop.finish.endBeforeStart") };
    if (Date.parse(endedAt) > now + 5 * 60_000) return { error: t("shop.finish.future") };
  }

  if (v.defectTypeId) {
    const { data: d } = await db.from("defect_types").select("id").eq("company_id", company.id).eq("id", v.defectTypeId).maybeSingle();
    if (!d) return { error: t("common.inputCheck") };
  }
  const prefix = `${company.id}/`;
  if (v.photoPaths.some((p) => !p.startsWith(prefix) || !p.includes(`/${log.id}/`) || p.includes(".."))) {
    return { error: t("common.noPermission") };
  }

  const r = await closeLog(company, log as LogRow, {
    endedAt,
    startedAt,
    result: v.result,
    defectTypeId: v.result === "defect" ? v.defectTypeId : null,
    inspectionValues: v.inspectionValues,
    note: v.note,
    photoPaths: v.photoPaths,
    timeEdited: edited,
    editReason: edited ? v.editReason : null,
  });
  if (r.error) return r;
  await recalcMolds(company.id, [log.mold_id as string]);
  refresh();
  return { ok: true };
}

/** 사진 1장 올릴 자리 (서명 업로드 주소). 진행 중인 내 작업에만 */
export async function prepareWorkPhoto(logId: string): Promise<{ path?: string; token?: string; error?: string }> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  if (!logIdSchema.safeParse(logId).success) return { error: t("common.inputCheck") };
  const { actor, company } = who;
  const open = await openLogOf(company.id, actor.workerId);
  if (!open || open.id !== logId) return { error: t("shop.noOpenLog") };
  const month = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
  const path = `${company.id}/${month}/${logId}/${crypto.randomUUID()}.jpg`;
  const { data, error } = await createAdminClient().storage.from(PHOTO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: t("shop.finish.photoFailed") };
  return { path, token: data.token };
}

/* ═════════════ 다른 작업 찾기 ═════════════ */

export async function findMolds(query: string): Promise<{ molds: MoldHit[]; error?: string }> {
  const who = await getShopActor();
  if (!who) return { molds: [], error: t("shop.sessionExpired") };
  return { molds: await searchShopMolds(who.company.id, query) };
}

export async function moldTasksForShop(moldId: string): Promise<{ tasks: ShopTask[]; error?: string }> {
  const who = await getShopActor();
  if (!who) return { tasks: [], error: t("shop.sessionExpired") };
  if (!z.string().uuid().safeParse(moldId).success) return { tasks: [] };
  return { tasks: await getMoldOpenTasks(who.company.id, moldId) };
}

/* ═════════════ 설비 비가동 (S42) ═════════════ */

const downtimeSchema = z.object({
  equipmentId: z.string().uuid(),
  reasonId: z.string().uuid(),
  note: z.string().trim().max(500),
});

export async function startDowntime(input: z.infer<typeof downtimeSchema>): Promise<Result> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  const parsed = downtimeSchema.safeParse(input);
  if (!parsed.success) return { error: t("shop.downtime.pick") };
  const { actor, company } = who;
  const v = parsed.data;
  const { error } = await createAdminClient().from("downtime_events").insert({
    company_id: company.id,
    equipment_id: v.equipmentId,
    reason_id: v.reasonId,
    worker_id: actor.workerId,
    note: v.note || null,
    source: "shop",
    created_by: null,
  });
  if (error) {
    if (error.code === "23505") return { error: t("shop.downtime.alreadyOpen") };
    if (error.code === "23503") return { error: t("common.inputCheck") };
    return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true };
}

export async function endDowntime(eventId: string): Promise<Result> {
  const who = await getShopActor();
  if (!who) return { error: t("shop.sessionExpired") };
  if (!z.string().uuid().safeParse(eventId).success) return { error: t("common.inputCheck") };
  const { error } = await createAdminClient()
    .from("downtime_events")
    .update({ ended_at: new Date().toISOString() })
    .eq("company_id", who.company.id)
    .eq("id", eventId)
    .is("ended_at", null);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}
