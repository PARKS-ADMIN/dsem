"use client";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import { createApiKey } from "@/lib/actions/api-keys";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** API 키 발급. 원문은 지금 한 번만 보여 준다 */
export function ApiKeyForm() {
  const [state, action] = useActionState<ActionState, FormData>(createApiKey, {});
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label={t("apiKeys.name")} htmlFor="api-key-name" required>
          <Input id="api-key-name" name="name" required maxLength={50} placeholder={t("apiKeys.namePlaceholder")} />
        </Field>
        <SubmitButton>{t("apiKeys.create")}</SubmitButton>
      </form>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && state.value && (
        <Alert tone="warn">
          <p className="font-semibold">{state.message}</p>
          <p className="mt-1">{t("apiKeys.showOnce")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code data-testid="new-api-key" className="break-all rounded bg-white px-2 py-1 font-mono text-sm text-slate-900">
              {state.value}
            </code>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(state.value!);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? t("common.copied") : t("common.copy")}
            </Button>
          </div>
        </Alert>
      )}
    </div>
  );
}
