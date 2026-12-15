"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";
import { resendSignup, signIn } from "../actions";

export function LoginForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [state, action] = useActionState<ActionState, FormData>(signIn, {});
  const [resendState, resendAction] = useActionState<ActionState, FormData>(resendSignup, {});

  return (
    <div className="space-y-5">
      {params.get("pw") === "1" && <Alert tone="ok">{t("auth.newPwDone")}</Alert>}
      {params.get("error") === "link" && <Alert tone="bad">{t("auth.linkInvalid")}</Alert>}

      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={params.get("next") ?? ""} />
        <Field label={t("auth.email")} htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label={t("auth.password")} htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {state.error && <Alert tone="bad">{state.error}</Alert>}
        <SubmitButton className="w-full" size="lg" pendingText={t("auth.loggingIn")}>
          {t("auth.login")}
        </SubmitButton>
      </form>

      {state.value === "needs_verify" && (
        <form action={resendAction} className="space-y-2">
          <input type="hidden" name="email" value={email} />
          <SubmitButton variant="secondary" className="w-full">
            {t("auth.resend")}
          </SubmitButton>
          {resendState.message && <Alert tone="ok">{resendState.message}</Alert>}
          {resendState.error && <Alert tone="bad">{resendState.error}</Alert>}
        </form>
      )}

      <div className="flex flex-col items-center gap-3 border-t border-slate-100 pt-5 text-[15px]">
        <Link href="/reset-password" className="text-slate-600 underline-offset-4 hover:underline">
          {t("auth.forgot")}
        </Link>
        <p className="text-slate-600">
          {t("auth.noAccount")}{" "}
          <Link href="/signup" className="font-semibold text-brand-600 underline-offset-4 hover:underline">
            {t("auth.toSignup")}
          </Link>
        </p>
      </div>
    </div>
  );
}
