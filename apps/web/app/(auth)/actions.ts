"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSiteUrl } from "@/lib/env";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

/** 외부 주소로 튕겨 나가지 않게 내부 경로만 허용 */
function safeNext(value: FormDataEntryValue | null): string | null {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : null;
}

async function siteUrl() {
  const h = await headers();
  return getSiteUrl(h.get("origin") ?? undefined);
}

const emailSchema = z.email();
const passwordSchema = z.string().min(8).regex(/[A-Za-z]/).regex(/[0-9]/);

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!emailSchema.safeParse(email).success) return { error: t("auth.emailInvalid") };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") return { error: t("auth.notVerified"), value: "needs_verify" };
    return { error: t("auth.badCredentials") };
  }
  redirect(safeNext(formData.get("next")) ?? "/start");
}

export async function signUp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const password2 = String(formData.get("password2") ?? "");
  const mode = formData.get("mode") === "join" ? "join" : "create";
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const agreed = formData.get("agree") === "on";

  if (!name) return { error: t("auth.nameRequired") };
  if (!emailSchema.safeParse(email).success) return { error: t("auth.emailInvalid") };
  if (!passwordSchema.safeParse(password).success) return { error: t("auth.pwWeak") };
  if (password !== password2) return { error: t("auth.pwMismatch") };
  if (mode === "join" && !/^[A-Z0-9]{8}$/.test(code)) return { error: t("auth.codeRequired") };
  if (!agreed) return { error: t("auth.agreeRequired") };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${await siteUrl()}/auth/confirm?next=/start`,
      data: { name, signup_mode: mode, invite_code: mode === "join" ? code : null },
    },
  });
  if (error) {
    if (error.code === "weak_password") return { error: t("auth.pwWeak") };
    if (error.code === "over_email_send_rate_limit") return { error: t("auth.resendWait") };
    return { error: t("common.unknownError") };
  }
  // 이메일 인증을 꺼 둔 프로젝트면 바로 세션이 생긴다
  if (data.session) redirect("/start");
  redirect(`/signup/verify?email=${encodeURIComponent(email)}`);
}

export async function resendSignup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!emailSchema.safeParse(email).success) return { error: t("auth.emailInvalid") };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${await siteUrl()}/auth/confirm?next=/start` },
  });
  if (error) return { error: t("auth.resendWait") };
  return { ok: true, message: t("auth.resent") };
}

export async function requestReset(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!emailSchema.safeParse(email).success) return { error: t("auth.emailInvalid") };
  const supabase = await createClient();
  // 가입 여부를 드러내지 않기 위해 결과와 상관없이 같은 안내를 보여준다
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await siteUrl()}/auth/confirm?next=/reset-password/new`,
  });
  return { ok: true, message: t("auth.resetSent") };
}

export async function updatePassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const password = String(formData.get("password") ?? "");
  const password2 = String(formData.get("password2") ?? "");
  if (!passwordSchema.safeParse(password).success) return { error: t("auth.pwWeak") };
  if (password !== password2) return { error: t("auth.pwMismatch") };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.code === "same_password" ? t("auth.pwWeak") : t("auth.linkInvalid") };
  redirect("/start");
}

export async function signOut() {
  const supabase = await createClient();
  // 이 기기만 로그아웃 (태블릿을 단말로 등록하고 로그아웃해도 관리자 PC 는 그대로, D-026)
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
