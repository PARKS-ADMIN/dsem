"use client";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState, type ReactNode } from "react";
import { Alert, Button, Input, Select } from "@/components/ui";
import { saveTemplate } from "@/lib/actions/templates";
import type { ProcessOption, TemplateFull, TemplateStep } from "@/lib/data/templates";
import { t } from "@/lib/i18n";
import { DIE_TYPES, EQUIPMENT_TYPES, type ActionState, type DieType, type EquipmentType } from "@/lib/types";

let seq = 0;
const num = (v: string): number | "" => (v === "" ? "" : Number(v));

/** S33 공정 템플릿 편집: 순서 바꾸기, 공정·설비종류·표준시간·간격·외주 */
export function TemplateFullEditor({ template, processes }: { template: TemplateFull; processes: ProcessOption[] }) {
  const sig = JSON.stringify(template);
  const [base, setBase] = useState(sig);
  const [v, setV] = useState(template);
  if (base !== sig) {
    // 서버에서 새 값이 오면 표를 다시 채운다
    setBase(sig);
    setV(template);
  }
  const [state, action, pending] = useActionState<ActionState, FormData>(saveTemplate, {});
  const dirty = JSON.stringify(v) !== sig;
  const total = v.steps.reduce((s, x) => s + (Number(x.hours) || 0), 0);

  const setStep = (i: number, patch: Partial<TemplateStep>) => setV((x) => ({ ...x, steps: x.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const move = (i: number, d: -1 | 1) =>
    setV((x) => {
      const steps = [...x.steps];
      const j = i + d;
      if (j < 0 || j >= steps.length) return x;
      [steps[i], steps[j]] = [steps[j], steps[i]];
      return { ...x, steps };
    });
  const remove = (i: number) => setV((x) => ({ ...x, steps: x.steps.filter((_, j) => j !== i) }));
  const add = () =>
    setV((x) => ({
      ...x,
      steps: [...x.steps, { id: `new-${++seq}`, process_id: "", default_equipment_type: "", hours: 8, gap_days: 0, is_outsourced: false }],
    }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("payload", JSON.stringify(v));
        startTransition(() => action(fd));
      }}
    >
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-semibold text-slate-600">
          {t("templates.name")}
          <Input className="mt-1 w-64" value={v.name} required maxLength={100} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </label>
        <label className="text-sm font-semibold text-slate-600">
          {t("templates.dieType")}
          <Select className="mt-1 w-40" value={v.die_type} onChange={(e) => setV({ ...v, die_type: e.target.value as DieType })}>
            {DIE_TYPES.map((d) => (
              <option key={d} value={d}>
                {t(`enums.dieType.${d}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[820px] text-[15px]">
          <thead className="bg-slate-50 text-left text-sm text-slate-600">
            <tr>
              <th className="w-14 px-2 py-2 font-semibold">{t("templates.seq")}</th>
              <th className="px-2 py-2 font-semibold">{t("templates.process")}</th>
              <th className="px-2 py-2 font-semibold">{t("templates.equipType")}</th>
              <th className="w-28 px-2 py-2 font-semibold">{t("templates.stdHours")}</th>
              <th className="w-32 px-2 py-2 font-semibold">{t("templates.gapDays")}</th>
              <th className="w-20 px-2 py-2 font-semibold">{t("templates.outsourced")}</th>
              <th className="w-32 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {v.steps.map((s, i) => (
              <tr key={s.id} className="border-t border-slate-100">
                <td className="px-2 py-1.5 text-slate-500 num">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <Select
                    aria-label={t("templates.process")}
                    value={s.process_id}
                    onChange={(e) => {
                      const p = processes.find((x) => x.id === e.target.value);
                      setStep(i, {
                        process_id: e.target.value,
                        ...(p ? { default_equipment_type: p.default_equipment_type ?? "", is_outsourced: p.is_outsourced_default } : {}),
                      });
                    }}
                  >
                    <option value="">{t("templates.selectProcess")}</option>
                    {processes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-2 py-1.5">
                  <Select
                    aria-label={t("templates.equipType")}
                    value={s.default_equipment_type}
                    onChange={(e) => setStep(i, { default_equipment_type: e.target.value as EquipmentType | "" })}
                  >
                    <option value="">{t("templates.noEquip")}</option>
                    {EQUIPMENT_TYPES.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-2 py-1.5">
                  <Input aria-label={t("templates.stdHours")} type="number" min={0} step="0.5" className="num" value={s.hours} onChange={(e) => setStep(i, { hours: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5">
                  <Input aria-label={t("templates.gapDays")} type="number" min={0} step="0.5" className="num" value={s.gap_days} onChange={(e) => setStep(i, { gap_days: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5 text-center">
                  <input
                    type="checkbox"
                    aria-label={t("templates.outsourced")}
                    className="h-5 w-5 accent-brand-600"
                    checked={s.is_outsourced}
                    onChange={(e) => setStep(i, { is_outsourced: e.target.checked })}
                  />
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex gap-1">
                    <IconBtn label={t("common.moveUp")} onClick={() => move(i, -1)} disabled={i === 0}>
                      <ArrowUp className="h-4 w-4" />
                    </IconBtn>
                    <IconBtn label={t("common.moveDown")} onClick={() => move(i, 1)} disabled={i === v.steps.length - 1}>
                      <ArrowDown className="h-4 w-4" />
                    </IconBtn>
                    <IconBtn label={t("common.delete")} onClick={() => remove(i)}>
                      <Trash2 className="h-4 w-4" />
                    </IconBtn>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={add}>
          {t("templates.addStep")}
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
        <span className="text-sm text-slate-600">{t("templates.totalHours", { h: Math.round(total * 10) / 10, n: v.steps.length })}</span>
        {dirty && <span className="text-sm text-warn">{t("molds.parts.unsaved")}</span>}
      </div>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && !dirty && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
    >
      {children}
    </button>
  );
}
