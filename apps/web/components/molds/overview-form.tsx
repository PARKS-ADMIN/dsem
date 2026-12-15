"use client";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Field, Input, Select, cx, inputClass } from "@/components/ui";
import { saveMoldInfo } from "@/lib/actions/molds";
import type { MoldDetail } from "@/lib/data/molds";
import { t } from "@/lib/i18n";
import { DIE_TYPES, type ActionState, type DieType } from "@/lib/types";

const num = (v: string): number | "" => (v === "" ? "" : Number(v));

/** S31 개요 탭 — 기본정보 수정. 금액 칸은 관리자·사무·경영자에게만 보인다 */
export function MoldOverviewForm({ mold, editable, showMoney }: { mold: MoldDetail; editable: boolean; showMoney: boolean }) {
  const [v, setV] = useState({
    op_no: mold.op_no ?? "",
    name: mold.name,
    die_type: mold.die_type,
    size_text: mold.size_text ?? "",
    weight_kg: (mold.weight_kg ?? "") as number | "",
    material: mold.material ?? "",
    planned_start: mold.planned_start ?? "",
    due_date: mold.due_date ?? "",
    memo: mold.memo ?? "",
    contract_amount: (mold.finance?.contract_amount ?? "") as number | "",
    target_cost: (mold.finance?.target_cost ?? "") as number | "",
  });
  const [state, action, pending] = useActionState<ActionState, FormData>(saveMoldInfo, {});
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));
  const dis = !editable;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const { contract_amount, target_cost, ...rest } = v;
        const payload = { id: mold.id, ...rest, ...(showMoney && editable ? { contract_amount, target_cost } : {}) };
        const fd = new FormData();
        fd.set("payload", JSON.stringify(payload));
        startTransition(() => action(fd));
      }}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={t("molds.name")} htmlFor="m-name" required>
          <Input id="m-name" value={v.name} disabled={dis} onChange={(e) => set({ name: e.target.value })} required />
        </Field>
        <Field label={t("molds.op")} htmlFor="m-op">
          <Input id="m-op" value={v.op_no} disabled={dis} onChange={(e) => set({ op_no: e.target.value })} />
        </Field>
        <Field label={t("molds.dieType")} htmlFor="m-die">
          <Select id="m-die" value={v.die_type} disabled={dis} onChange={(e) => set({ die_type: e.target.value as DieType })}>
            {DIE_TYPES.map((d) => (
              <option key={d} value={d}>
                {t(`enums.dieType.${d}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("molds.size")} htmlFor="m-size">
          <Input id="m-size" value={v.size_text} disabled={dis} placeholder="2400 x 1600 x 900" onChange={(e) => set({ size_text: e.target.value })} />
        </Field>
        <Field label={t("molds.weight")} htmlFor="m-weight">
          <Input id="m-weight" type="number" min={0} step="0.1" className="num" value={v.weight_kg} disabled={dis} onChange={(e) => set({ weight_kg: num(e.target.value) })} />
        </Field>
        <Field label={t("molds.material")} htmlFor="m-material">
          <Input id="m-material" value={v.material} disabled={dis} placeholder="FC300 / SKD11" onChange={(e) => set({ material: e.target.value })} />
        </Field>
        <Field label={t("molds.plannedStart")} htmlFor="m-start">
          <Input id="m-start" type="date" value={v.planned_start} disabled={dis} onChange={(e) => set({ planned_start: e.target.value })} />
        </Field>
        <Field label={t("molds.dueDate")} htmlFor="m-due">
          <Input id="m-due" type="date" value={v.due_date} disabled={dis} onChange={(e) => set({ due_date: e.target.value })} />
        </Field>
        <div />
        {showMoney && (
          <>
            <Field label={t("molds.contractAmount")} htmlFor="m-contract">
              <Input id="m-contract" type="number" min={0} step={10000} className="num" value={v.contract_amount} disabled={dis} onChange={(e) => set({ contract_amount: num(e.target.value) })} />
            </Field>
            <Field label={t("molds.targetCost")} htmlFor="m-target">
              <Input id="m-target" type="number" min={0} step={10000} className="num" value={v.target_cost} disabled={dis} onChange={(e) => set({ target_cost: num(e.target.value) })} />
            </Field>
            <div />
          </>
        )}
        <div className="md:col-span-3">
          <Field label={t("molds.memo")} htmlFor="m-memo">
            <textarea id="m-memo" rows={3} className={cx(inputClass, "py-2")} value={v.memo} disabled={dis} onChange={(e) => set({ memo: e.target.value })} />
          </Field>
        </div>
      </div>
      {editable && (
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
      )}
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
