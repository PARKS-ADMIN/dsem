"use client";
import { useState, useTransition } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { finishDowntime, registerDowntime } from "@/lib/actions/equipment";
import { fromKstInput } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** S51 [비가동 직접 등록] · [비가동 끝] (선택 상자가 있어 onSubmit + startTransition, D-005) */
export function DowntimeForm(props: {
  equipmentId: string;
  reasons: { id: string; name: string }[];
  open: { id: string; label: string } | null;
}) {
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [startedAt, setStartedAt] = useState("");
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();

  if (props.open) {
    const openId = props.open.id;
    return (
      <div className="space-y-3">
        <Alert tone="bad">{props.open.label}</Alert>
        {state.error && <Alert tone="bad">{state.error}</Alert>}
        <Button
          type="button"
          variant="danger"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setState(await finishDowntime(openId));
            })
          }
        >
          {t("equipment.downtime.end")}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const at = startedAt ? fromKstInput(startedAt) : null;
        if (startedAt && !at) {
          setState({ error: t("common.inputCheck") });
          return;
        }
        start(async () => {
          const r = await registerDowntime({ equipmentId: props.equipmentId, reasonId, note, startedAt: at });
          setState(r);
          if (r.ok) {
            setReasonId("");
            setNote("");
            setStartedAt("");
          }
        });
      }}
    >
      <p className="text-[13px] text-slate-500">{t("equipment.downtime.registerHint")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("equipment.downtime.reason")} htmlFor="dt-reason" required>
          <Select id="dt-reason" value={reasonId} onChange={(e) => setReasonId(e.target.value)} required>
            <option value="">{t("equipment.downtime.pickReason")}</option>
            {props.reasons.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("equipment.downtime.startedAt")} htmlFor="dt-start" hint={t("equipment.downtime.startedAtHint")}>
          <Input id="dt-start" type="datetime-local" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} />
        </Field>
        <Field label={t("equipment.downtime.note")} htmlFor="dt-note">
          <Input id="dt-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.message}</Alert>}
      <Button type="submit" variant="danger" disabled={pending || !reasonId}>
        {t("equipment.downtime.submit")}
      </Button>
    </form>
  );
}
