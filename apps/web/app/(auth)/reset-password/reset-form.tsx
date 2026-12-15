"use client";
import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";
import { requestReset } from "../actions";

export function ResetForm() {
  const [state, action] = useActionState<ActionState, FormData>(requestReset, {});
  return (
    <form action={action} className="space-y-4">
      <Field label={t("auth.email")} htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required />
      </Field>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
      <SubmitButton className="w-full" size="lg">
        {t("auth.resetSubmit")}
      </SubmitButton>
      <p className="text-center text-[15px]">
        <Link href="/login" className="font-semibold text-brand-600 underline-offset-4 hover:underline">
          {t("auth.toLogin")}
        </Link>
      </p>
    </form>
  );
}
