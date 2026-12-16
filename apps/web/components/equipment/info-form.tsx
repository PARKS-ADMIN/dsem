"use client";
import { useActionState } from "react";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { updateEquipmentInfo } from "@/lib/actions/equipment";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** S51 [수정]: 설비명·제작사·모델·설치일 */
export function EquipmentInfoForm(props: { id: string; name: string; maker: string | null; model: string | null; installedOn: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateEquipmentInfo, {});
  return (
    <form action={action} className="space-y-3" key={`${props.name}|${props.maker}|${props.model}|${props.installedOn}`}>
      <input type="hidden" name="id" value={props.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("equipment.name")} htmlFor="eq-name" required>
          <Input id="eq-name" name="name" defaultValue={props.name} required maxLength={100} />
        </Field>
        <Field label={t("equipment.maker")} htmlFor="eq-maker">
          <Input id="eq-maker" name="maker" defaultValue={props.maker ?? ""} maxLength={100} />
        </Field>
        <Field label={t("equipment.model")} htmlFor="eq-model">
          <Input id="eq-model" name="model" defaultValue={props.model ?? ""} maxLength={200} />
        </Field>
        <Field label={t("equipment.installedOn")} htmlFor="eq-installed">
          <Input id="eq-installed" name="installedOn" type="date" defaultValue={props.installedOn ?? ""} />
        </Field>
      </div>
      <p className="text-[13px] text-slate-500">{t("equipment.editHint")}</p>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.message}</Alert>}
      <SubmitButton>{t("common.save")}</SubmitButton>
    </form>
  );
}
