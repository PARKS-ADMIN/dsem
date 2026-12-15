"use client";
import { KeyRound } from "lucide-react";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Badge, Button, Field, Input } from "@/components/ui";
import { addWorker, resetWorkerPin, toggleWorker } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import type { ActionState, Worker } from "@/lib/types";

/** 현장 작업자 명단 + PIN (PRD 4.3 현장 단말 모드) */
export function WorkersPanel({ workers, withPin }: { workers: Worker[]; withPin: string[] }) {
  const [addState, addAction] = useActionState<ActionState, FormData>(addWorker, {});
  const pinSet = new Set(withPin);

  return (
    <div className="space-y-5">
      <form action={addAction} key={addState.message ?? "add"} className="grid gap-3 sm:grid-cols-[1fr_140px_140px_auto] sm:items-end">
        <Field label={t("onboarding.workerName")} htmlFor="w-name" required>
          <Input id="w-name" name="name" required />
        </Field>
        <Field label={t("onboarding.workerNo")} htmlFor="w-no">
          <Input id="w-no" name="employee_no" />
        </Field>
        <Field label={t("onboarding.workerPin")} htmlFor="w-pin">
          <Input id="w-pin" name="pin" inputMode="numeric" pattern="\d{4}" maxLength={4} className="font-mono tracking-[0.3em]" />
        </Field>
        <SubmitButton>{t("onboarding.addWorker")}</SubmitButton>
      </form>
      {addState.error && <Alert tone="bad">{addState.error}</Alert>}
      {addState.message && <Alert tone="ok">{addState.message}</Alert>}

      {workers.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {workers.map((w) => (
            <WorkerRow key={w.id} worker={w} hasPin={pinSet.has(w.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function WorkerRow({ worker, hasPin }: { worker: Worker; hasPin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(resetWorkerPin, {});

  return (
    <li className={worker.active ? "p-3" : "p-3 opacity-60"}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-24 text-[15px] font-semibold">{worker.name}</span>
        {worker.employee_no && <span className="text-sm text-slate-500">{worker.employee_no}</span>}
        <Badge tone={hasPin ? "ok" : "warn"}>{hasPin ? t("onboarding.pinSet") : t("onboarding.pinNone")}</Badge>
        {!worker.active && <Badge>{t("status.disabled")}</Badge>}
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen((o) => !o)}>
            <KeyRound className="h-4 w-4" /> {t("onboarding.resetPin")}
          </Button>
          <form action={toggleWorker}>
            <input type="hidden" name="worker_id" value={worker.id} />
            <input type="hidden" name="active" value={String(!worker.active)} />
            <Button type="submit" variant="ghost">
              {worker.active ? t("settings.disable") : t("settings.enable")}
            </Button>
          </form>
        </div>
      </div>
      {open && (
        <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="worker_id" value={worker.id} />
          <Input
            name="pin"
            aria-label={t("onboarding.workerPin")}
            placeholder={t("onboarding.workerPin")}
            inputMode="numeric"
            pattern="\d{4}"
            maxLength={4}
            required
            className="w-40 font-mono tracking-[0.3em]"
          />
          <SubmitButton>{t("common.save")}</SubmitButton>
          {state.error && <span className="text-sm text-bad">{state.error}</span>}
          {state.message && <span className="text-sm text-ok">{state.message}</span>}
        </form>
      )}
    </li>
  );
}
