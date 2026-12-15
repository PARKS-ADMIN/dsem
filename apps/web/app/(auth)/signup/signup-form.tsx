"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input, cx } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";
import { signUp } from "../actions";

export function SignupForm() {
  const params = useSearchParams();
  const initialCode = (params.get("code") ?? "").toUpperCase();
  const [mode, setMode] = useState<"create" | "join">(initialCode ? "join" : "create");
  const [state, action] = useActionState<ActionState, FormData>(signUp, {});

  return (
    <form action={action} className="space-y-4">
      <Field label={t("auth.name")} htmlFor="name" required>
        <Input id="name" name="name" autoComplete="name" required />
      </Field>
      <Field label={t("auth.email")} htmlFor="email" required>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required />
      </Field>
      <Field label={t("auth.password")} htmlFor="password" hint={t("auth.passwordRule")} required>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      <Field label={t("auth.passwordConfirm")} htmlFor="password2" required>
        <Input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
      </Field>

      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-semibold text-slate-700">{t("auth.signupMode")}</legend>
        {(["create", "join"] as const).map((m) => (
          <label
            key={m}
            className={cx(
              "flex cursor-pointer gap-3 rounded-lg border p-3",
              mode === m ? "border-brand-500 bg-brand-50" : "border-slate-200",
            )}
          >
            <input
              type="radio"
              name="mode"
              value={m}
              checked={mode === m}
              onChange={() => setMode(m)}
              className="mt-1 h-4 w-4 accent-brand-600"
            />
            <span>
              <span className="block font-semibold">{t(m === "create" ? "auth.modeCreate" : "auth.modeJoin")}</span>
              <span className="block text-[13px] text-slate-600">
                {t(m === "create" ? "auth.modeCreateHelp" : "auth.modeJoinHelp")}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {mode === "join" && (
        <Field label={t("auth.inviteCode")} htmlFor="code" required>
          <Input
            id="code"
            name="code"
            defaultValue={initialCode}
            maxLength={8}
            autoCapitalize="characters"
            className="font-mono text-lg tracking-[0.3em] uppercase"
            required
          />
        </Field>
      )}

      <label className="flex items-start gap-2 text-[15px]">
        <input type="checkbox" name="agree" className="mt-1 h-4 w-4 accent-brand-600" required />
        <span>{t("auth.agree")}</span>
      </label>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <SubmitButton className="w-full" size="lg" pendingText={t("auth.signingUp")}>
        {t("auth.signupSubmit")}
      </SubmitButton>

      <p className="border-t border-slate-100 pt-5 text-center text-[15px] text-slate-600">
        {t("auth.haveAccount")}{" "}
        <Link href="/login" className="font-semibold text-brand-600 underline-offset-4 hover:underline">
          {t("auth.toLogin")}
        </Link>
      </p>
    </form>
  );
}
