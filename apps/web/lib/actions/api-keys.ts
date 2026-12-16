"use server";
import { refresh } from "next/cache";
import { requireMember } from "@/lib/auth";
import { newApiKey } from "@/lib/api-keys";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

/** 설정 › API 키 발급 (관리자). 원문은 이번 응답에만 담는다 */
export async function createApiKey(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin"] });
  const name = String(fd.get("name") ?? "").trim().slice(0, 50);
  if (!name) return { error: t("apiKeys.nameRequired") };
  const k = newApiKey();
  const supabase = await createClient();
  const { error } = await supabase.from("api_keys").insert({ company_id: ctx.company.id, name, key_prefix: k.prefix, key_hash: k.hash });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: t("apiKeys.created", { name }), value: k.key };
}

/** API 키 폐기 (되돌릴 수 없음) */
export async function revokeApiKey(fd: FormData): Promise<void> {
  const ctx = await requireMember({ roles: ["admin"] });
  const id = String(fd.get("id") ?? "");
  const supabase = await createClient();
  await supabase.from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("company_id", ctx.company.id).eq("id", id).is("revoked_at", null);
  refresh();
}
