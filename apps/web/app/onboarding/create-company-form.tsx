"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { createCompany } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export function CreateCompanyForm() {
  const [state, action] = useActionState<ActionState, FormData>(createCompany, {});
  return (
    <form action={action} className="space-y-4">
      <Field label={t("onboarding.companyName")} htmlFor="company-name" required>
        <Input id="company-name" name="name" placeholder="(주)대성엔지니어링" required autoFocus />
      </Field>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <SubmitButton size="lg" pendingText={t("common.saving")}>
        {t("onboarding.createCompany")}
      </SubmitButton>
    </form>
  );
}
