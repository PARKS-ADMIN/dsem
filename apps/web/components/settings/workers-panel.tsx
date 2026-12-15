"use client";
import { KeyRound } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Badge, Button, Field, Input, Select } from "@/components/ui";
import {
  addWorker,
  resetWorkerPin,
  toggleWorker,
} from "@/lib/actions/settings";
import { linkWorkerAccount } from "@/lib/actions/shop";
import { t } from "@/lib/i18n";
import type { ActionState, Worker } from "@/lib/types";

/** 현장 작업자 명단 + PIN (PRD 4.3 현장 단말 모드) */
type Account = { userId: string; label: string };

export function WorkersPanel({
  workers,
  withPin,
  accounts = [],
}: {
  workers: Worker[];
  withPin: string[];
  accounts?: Account[];
}) {
  const [addState, addAction] = useActionState<ActionState, FormData>(
    addWorker,
    {},
  );
  const pinSet = new Set(withPin);

  return (
    <div className="space-y-5">
      <form
        action={addAction}
        key={addState.message ?? "add"}
        className="grid gap-3 sm:grid-cols-[1fr_140px_140px_auto] sm:items-end"
      >
        <Field label={t("onboarding.workerName")} htmlFor="w-name" required>
          <Input id="w-name" name="name" required />
        </Field>
        <Field label={t("onboarding.workerNo")} htmlFor="w-no">
          <Input id="w-no" name="employee_no" />
        </Field>
        <Field label={t("onboarding.workerPin")} htmlFor="w-pin">
          <Input
            id="w-pin"
            name="pin"
            inputMode="numeric"
            pattern="\d{4}"
            maxLength={4}
            className="font-mono tracking-[0.3em]"
          />
        </Field>
        <SubmitButton>{t("onboarding.addWorker")}</SubmitButton>
      </form>
      {addState.error && <Alert tone="bad">{addState.error}</Alert>}
      {addState.message && <Alert tone="ok">{addState.message}</Alert>}

      {workers.length > 0 && accounts.length > 0 && (
        <p className="text-sm text-slate-500">{t("kiosk.accountHelp")}</p>
      )}
      {workers.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {workers.map((w) => (
            <WorkerRow
              key={w.id}
              worker={w}
              hasPin={pinSet.has(w.id)}
              accounts={accounts}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function WorkerRow({
  worker,
  hasPin,
  accounts,
}: {
  worker: Worker;
  hasPin: boolean;
  accounts: Account[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(
    resetWorkerPin,
    {},
  );
  const [linkState, linkAction] = useActionState<ActionState, FormData>(
    linkWorkerAccount,
    {},
  );
  // 선택 상자는 폼 초기화를 피하려고 직접 보낸다 (D-005)
  const [account, setAccount] = useState(worker.user_id ?? "");
  function changeAccount(userId: string) {
    setAccount(userId);
    const fd = new FormData();
    fd.set("worker_id", worker.id);
    fd.set("user_id", userId);
    startTransition(() => linkAction(fd));
  }

  return (
    <li className={worker.active ? "p-3" : "p-3 opacity-60"}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-24 text-[15px] font-semibold">
          {worker.name}
        </span>
        {worker.employee_no && (
          <span className="text-sm text-slate-500">{worker.employee_no}</span>
        )}
        <Badge tone={hasPin ? "ok" : "warn"}>
          {hasPin ? t("onboarding.pinSet") : t("onboarding.pinNone")}
        </Badge>
        {!worker.active && <Badge>{t("status.disabled")}</Badge>}
        {accounts.length > 0 && (
          <div className="flex items-center gap-2">
            <Select
              aria-label={`${worker.name} ${t("kiosk.account")}`}
              value={account}
              onChange={(e) => changeAccount(e.target.value)}
              className="w-56"
            >
              <option value="">{t("kiosk.noAccount")}</option>
              {accounts.map((a) => (
                <option key={a.userId} value={a.userId}>
                  {a.label}
                </option>
              ))}
            </Select>
            {linkState.error && (
              <span className="text-sm text-bad">{linkState.error}</span>
            )}
            {linkState.message && (
              <span className="text-sm text-ok">{linkState.message}</span>
            )}
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setOpen((o) => !o)}
          >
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
        <form
          action={action}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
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
          {state.error && (
            <span className="text-sm text-bad">{state.error}</span>
          )}
          {state.message && (
            <span className="text-sm text-ok">{state.message}</span>
          )}
        </form>
      )}
    </li>
  );
}
