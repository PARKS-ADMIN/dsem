"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { canEdit, requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const uuid = z.string().uuid();

const infoSchema = z.object({
  id: uuid,
  name: z.string().trim().min(1).max(100),
  maker: z.string().trim().max(100),
  model: z.string().trim().max(200),
  installedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
});

/** S51 [수정]: 설비명·제작사·모델·설치일 (종류·임률·사용 여부는 설정 → 설비에서) */
export async function updateEquipmentInfo(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireMember();
  if (!canEdit(ctx.role)) return { error: t("common.noPermission") };
  const parsed = infoSchema.safeParse({
    id: fd.get("id"),
    name: fd.get("name") ?? "",
    maker: fd.get("maker") ?? "",
    model: fd.get("model") ?? "",
    installedOn: fd.get("installedOn") ?? "",
  });
  if (!parsed.success) return { error: t("common.inputCheck") };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("equipment")
    .update({ name: v.name, maker: v.maker || null, model: v.model || null, installed_on: v.installedOn || null })
    .eq("company_id", ctx.company.id)
    .eq("id", v.id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("common.saved") };
}

const downtimeSchema = z.object({
  equipmentId: uuid,
  reasonId: uuid,
  note: z.string().trim().max(500),
  /** 비우면 지금 */
  startedAt: z.string().datetime({ offset: true }).nullable(),
});

/** S51 [비가동 직접 등록] (사무실 PC) */
export async function registerDowntime(input: z.infer<typeof downtimeSchema>): Promise<ActionState> {
  const ctx = await requireMember();
  if (!canEdit(ctx.role)) return { error: t("common.noPermission") };
  const parsed = downtimeSchema.safeParse(input);
  if (!parsed.success) return { error: t("shop.downtime.pick") };
  const v = parsed.data;
  const now = Date.now();
  if (v.startedAt && (Date.parse(v.startedAt) > now + 60_000 || Date.parse(v.startedAt) < now - 7 * 86_400_000)) {
    return { error: t("equipment.downtime.timeRange") };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("downtime_events").insert({
    company_id: ctx.company.id,
    equipment_id: v.equipmentId,
    reason_id: v.reasonId,
    note: v.note || null,
    started_at: v.startedAt ?? new Date(now).toISOString(),
    source: "pc",
  });
  if (error) {
    if (error.code === "23505") return { error: t("shop.downtime.alreadyOpen") };
    return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true, message: t("shop.downtime.started") };
}

/** 열린 비가동 끝내기 (사무실 PC) */
export async function finishDowntime(eventId: string): Promise<ActionState> {
  const ctx = await requireMember();
  if (!canEdit(ctx.role)) return { error: t("common.noPermission") };
  if (!uuid.safeParse(eventId).success) return { error: t("common.inputCheck") };
  const supabase = await createClient();
  const { error } = await supabase
    .from("downtime_events")
    .update({ ended_at: new Date().toISOString() })
    .eq("company_id", ctx.company.id)
    .eq("id", eventId)
    .is("ended_at", null);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("shop.downtime.ended") };
}
