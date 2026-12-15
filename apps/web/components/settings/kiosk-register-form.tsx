"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { registerKiosk } from "@/lib/actions/shop";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export function KioskRegisterForm() {
  const [state, action] = useActionState<ActionState, FormData>(registerKiosk, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label={t("kiosk.name")} htmlFor="kiosk-name" required>
        <Input id="kiosk-name" name="name" required maxLength={50} placeholder={t("kiosk.namePlaceholder")} />
      </Field>
      <SubmitButton>{t("kiosk.registerHere")}</SubmitButton>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
    </form>
  );
}
