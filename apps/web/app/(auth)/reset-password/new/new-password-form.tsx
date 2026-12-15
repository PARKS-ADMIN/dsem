"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";
import { updatePassword } from "../../actions";

export function NewPasswordForm() {
  const [state, action] = useActionState<ActionState, FormData>(updatePassword, {});
  return (
    <form action={action} className="space-y-4">
      <Field label={t("auth.password")} htmlFor="password" hint={t("auth.passwordRule")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      <Field label={t("auth.passwordConfirm")} htmlFor="password2">
        <Input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <SubmitButton className="w-full" size="lg">
        {t("auth.newPwSubmit")}
      </SubmitButton>
    </form>
  );
}
