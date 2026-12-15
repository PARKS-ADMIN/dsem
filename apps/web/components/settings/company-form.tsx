"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { saveCompany } from "@/lib/actions/settings";
import { t, tList } from "@/lib/i18n";
import type { ActionState, Company } from "@/lib/types";

const hhmm = (v: string) => v.slice(0, 5);

export function CompanyForm({
  company,
  defaultRate,
  submitLabel,
}: {
  company: Company;
  defaultRate: number | null;
  submitLabel?: string;
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveCompany, {});
  const weekdays = tList("onboarding.weekdays");

  return (
    <form action={action} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("onboarding.companyName")} htmlFor="name" required>
          <Input id="name" name="name" defaultValue={company.name} required />
        </Field>
        <Field label={t("onboarding.bizNo")} htmlFor="biz_no">
          <Input id="biz_no" name="biz_no" defaultValue={company.biz_no ?? ""} inputMode="numeric" placeholder="000-00-00000" />
        </Field>
        <Field label={t("onboarding.moldPrefix")} htmlFor="mold_no_prefix" hint={t("onboarding.moldPrefixHelp")} required>
          <Input id="mold_no_prefix" name="mold_no_prefix" defaultValue={company.mold_no_prefix} maxLength={6} required />
        </Field>
        <Field label={t("onboarding.targetRatio")} htmlFor="target_ratio">
          <Input
            id="target_ratio"
            name="target_ratio"
            type="number"
            min={1}
            max={200}
            step={0.1}
            defaultValue={Math.round(Number(company.target_cost_ratio) * 1000) / 10}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Field label={t("onboarding.workStart")} htmlFor="work_start">
          <Input id="work_start" name="work_start" type="time" defaultValue={hhmm(company.work_start)} required />
        </Field>
        <Field label={t("onboarding.workEnd")} htmlFor="work_end">
          <Input id="work_end" name="work_end" type="time" defaultValue={hhmm(company.work_end)} required />
        </Field>
        <Field label={t("onboarding.lunchStart")} htmlFor="lunch_start">
          <Input id="lunch_start" name="lunch_start" type="time" defaultValue={hhmm(company.lunch_start)} required />
        </Field>
        <Field label={t("onboarding.lunchEnd")} htmlFor="lunch_end">
          <Input id="lunch_end" name="lunch_end" type="time" defaultValue={hhmm(company.lunch_end)} required />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-slate-700">{t("onboarding.workDays")}</legend>
        <div className="flex flex-wrap gap-2">
          {weekdays.map((label, i) => (
            <label key={label} className="cursor-pointer">
              <input
                type="checkbox"
                name="work_days"
                value={i + 1}
                defaultChecked={company.work_days.includes(i + 1)}
                className="peer sr-only"
              />
              <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 font-semibold text-slate-600 peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500">
                {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="sm:max-w-sm">
        <Field label={t("onboarding.defaultRate")} htmlFor="default_rate" hint={t("onboarding.defaultRateHelp")}>
          <Input
            id="default_rate"
            name="default_rate"
            type="number"
            min={0}
            step={1000}
            inputMode="numeric"
            defaultValue={defaultRate ?? 50000}
            className="num"
          />
        </Field>
      </div>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
      <SubmitButton pendingText={t("common.saving")}>{submitLabel ?? t("common.save")}</SubmitButton>
    </form>
  );
}
