"use client";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Input, cx } from "@/components/ui";
import { saveTemplateSteps } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export interface TemplateView {
  id: string;
  name: string;
  steps: { id: string; processName: string; hours: number; outsourced: boolean }[];
}

/** 공정 템플릿 표준시간 편집 (PRD S06-3, S33의 간단판) */
export function TemplateEditor({ templates }: { templates: TemplateView[] }) {
  const [active, setActive] = useState(templates[0]?.id ?? "");
  const [data, setData] = useState(templates);
  const [state, action, pending] = useActionState<ActionState, FormData>(saveTemplateSteps, {});
  const current = data.find((tp) => tp.id === active);
  const totalHours = current?.steps.reduce((s, x) => s + (Number(x.hours) || 0), 0) ?? 0;

  const update = (stepId: string, patch: Partial<TemplateView["steps"][number]>) =>
    setData((ts) => ts.map((tp) => ({ ...tp, steps: tp.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)) })));

  const allSteps = data.flatMap((tp) => tp.steps.map((s) => ({ id: s.id, hours: s.hours, outsourced: s.outsourced })));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="steps" value={JSON.stringify(allSteps)} />
      <div role="tablist" className="flex flex-wrap gap-2">
        {data.map((tp) => (
          <button
            key={tp.id}
            type="button"
            role="tab"
            aria-selected={tp.id === active}
            onClick={() => setActive(tp.id)}
            className={cx(
              "min-h-11 rounded-lg border px-4 text-[15px] font-semibold",
              tp.id === active ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700",
            )}
          >
            {tp.name}
          </button>
        ))}
      </div>

      {current && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[480px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="w-14 px-3 py-2 font-semibold">순서</th>
                <th className="px-3 py-2 font-semibold">공정</th>
                <th className="w-40 px-3 py-2 font-semibold">{t("onboarding.stdHours")}</th>
                <th className="w-20 px-3 py-2 text-center font-semibold">{t("onboarding.outsourced")}</th>
              </tr>
            </thead>
            <tbody>
              {current.steps.map((s, i) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 text-slate-500 num">{i + 1}</td>
                  <td className="px-3 py-1.5 font-medium">{s.processName}</td>
                  <td className="px-2 py-1.5">
                    <Input
                      aria-label={`${s.processName} ${t("onboarding.stdHours")}`}
                      type="number"
                      min={0}
                      step={0.5}
                      inputMode="decimal"
                      className="num"
                      value={s.hours}
                      onChange={(e) => update(s.id, { hours: Number(e.target.value) })}
                    />
                  </td>
                  <td className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${s.processName} ${t("onboarding.outsourced")}`}
                      checked={s.outsourced}
                      onChange={(e) => update(s.id, { outsourced: e.target.checked })}
                      className="h-5 w-5 accent-brand-600"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
              <tr>
                <td colSpan={2} className="px-3 py-2 font-semibold">합계</td>
                <td className="px-3 py-2 font-semibold num">{totalHours.toLocaleString("ko-KR")} 시간</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? t("common.saving") : t("common.save")}
      </Button>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
