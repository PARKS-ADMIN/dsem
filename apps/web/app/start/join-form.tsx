"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Input } from "@/components/ui";
import { joinCompany } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export function JoinForm({ defaultCode }: { defaultCode: string }) {
  const [state, action] = useActionState<ActionState, FormData>(joinCompany, {});
  return (
    <form action={action} className="space-y-3">
      <Input
        name="code"
        aria-label={t("auth.inviteCode")}
        defaultValue={defaultCode}
        maxLength={8}
        placeholder="ABCD2345"
        autoCapitalize="characters"
        className="font-mono text-lg tracking-[0.3em] uppercase"
        required
      />
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <SubmitButton variant="secondary" size="lg" className="w-full">
        {t("start.joinButton")}
      </SubmitButton>
    </form>
  );
}
