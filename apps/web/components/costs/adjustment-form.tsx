"use client";
import { useActionState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { addCostAdjustment } from "@/lib/actions/costs";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

const CATS = ["other", "material", "outsourcing", "internal"] as const;

/** S71 [기타 비용 추가] */
export function AdjustmentForm({ moldId, today }: { moldId: string; today: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addCostAdjustment, {});
  return (
    <form action={action} className="space-y-3" key={state.ok ? state.message : "f"}>
      <input type="hidden" name="mold_id" value={moldId} />
      <div className="grid gap-3 sm:grid-cols-[10rem_10rem_10rem_1fr_auto] sm:items-end">
        <Field label={t("costs.category")} htmlFor="adj-category">
          <Select id="adj-category" name="category" defaultValue="other">
            {CATS.map((c) => (
              <option key={c} value={c}>
                {t(`costs.cat.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("costs.amount")} htmlFor="adj-amount">
          <Input id="adj-amount" name="amount" type="number" step={1} inputMode="numeric" className="num" required />
        </Field>
        <Field label={t("costs.date")} htmlFor="adj-date">
          <Input id="adj-date" name="cost_date" type="date" defaultValue={today} required />
        </Field>
        <Field label={t("costs.memo")} htmlFor="adj-memo">
          <Input id="adj-memo" name="memo" maxLength={200} required placeholder={t("costs.memoHint")} />
        </Field>
        <Button type="submit" disabled={pending}>
          {t("costs.addAdj")}
        </Button>
      </div>
      <p className="text-[13px] text-slate-500">{t("costs.adjHelp")}</p>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
