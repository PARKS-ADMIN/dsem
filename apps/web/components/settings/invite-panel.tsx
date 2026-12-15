"use client";
import { Copy } from "lucide-react";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Field, Select } from "@/components/ui";
import { createInvite } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import { ROLES, type ActionState } from "@/lib/types";

/** 초대코드 만들기 + 링크 복사 */
export function InvitePanel({ siteUrl }: { siteUrl: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createInvite, {});
  const [copied, setCopied] = useState<string | null>(null);
  const link = state.value ? `${siteUrl}/signup?code=${state.value}` : "";

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Field label={t("onboarding.inviteRole")} htmlFor="invite-role" hint={t("onboarding.inviteDays")}>
            <Select id="invite-role" name="role" defaultValue="manager">
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`roles.${r}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <SubmitButton className="mb-6">{t("onboarding.makeInvite")}</SubmitButton>
      </form>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.value && (
        <div className="space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-3xl font-bold tracking-[0.25em] text-brand-900">{state.value}</span>
            <Button type="button" variant="secondary" onClick={() => copy(state.value!)}>
              <Copy className="h-4 w-4" /> {copied === state.value ? t("common.copied") : t("common.copy")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-slate-700">{t("onboarding.inviteLink")}</span>
            <code className="break-all rounded bg-white px-2 py-1 text-slate-700">{link}</code>
            <Button type="button" variant="ghost" onClick={() => copy(link)}>
              <Copy className="h-4 w-4" /> {copied === link ? t("common.copied") : t("common.copy")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
