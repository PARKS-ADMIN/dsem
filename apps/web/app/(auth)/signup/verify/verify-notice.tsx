"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";
import { resendSignup } from "../../actions";

export function VerifyNotice() {
  const email = useSearchParams().get("email") ?? "";
  const [state, action] = useActionState<ActionState, FormData>(resendSignup, {});

  return (
    <div className="space-y-4 text-[15px]">
      <p className="text-slate-700">{t("auth.verifyBody", { email: email || "입력하신 주소" })}</p>
      <p className="text-slate-500">{t("auth.verifyHint")}</p>
      <form action={action}>
        <input type="hidden" name="email" value={email} />
        <SubmitButton variant="secondary" className="w-full">
          {t("auth.resend")}
        </SubmitButton>
      </form>
      {state.message && <Alert tone="ok">{state.message}</Alert>}
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <p className="text-center">
        <Link href="/login" className="font-semibold text-brand-600 underline-offset-4 hover:underline">
          {t("auth.toLogin")}
        </Link>
      </p>
    </div>
  );
}
