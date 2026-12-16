"use client";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, Field, Input, Select, buttonClass, cx, inputClass } from "@/components/ui";
import { loadChangeTasks, saveChange } from "@/lib/actions/changes";
import { t } from "@/lib/i18n";
import { CHANGE_REQUESTERS, CHANGE_STATUSES, CHANGE_TYPES, type ActionState, type ChangeRequester, type ChangeStatus, type ChangeType } from "@/lib/types";

type Opt = { id: string; label: string };

export interface ChangeFormValues {
  id?: string;
  mold_id: string;
  type: ChangeType;
  title: string;
  description: string;
  requester: ChangeRequester;
  requested_on: string;
  tryout_round: number | "";
  task_id: string;
  defect_type_id: string;
  revision: string;
  est_hours: number | "";
  est_cost: number | "";
  billable: boolean;
  bill_amount: number | "";
  billed: boolean;
  status: ChangeStatus;
  assignee_user_id: string;
}

const num = (v: string) => (v === "" ? "" : Math.max(0, Number(v)));

/** S61 변경 등록·수정 */
export function ChangeForm(props: {
  initial: ChangeFormValues;
  molds: Opt[];
  tasks: Opt[];
  defectTypes: Opt[];
  members: Opt[];
  moldLocked: boolean;
  cancelHref: string;
}) {
  const [v, setV] = useState<ChangeFormValues>(props.initial);
  const [tasks, setTasks] = useState<Opt[]>(props.tasks);
  const [state, action, pending] = useActionState<ActionState, FormData>(saveChange, {});
  const set = (patch: Partial<ChangeFormValues>) => setV((x) => ({ ...x, ...patch }));

  async function changeMold(id: string) {
    set({ mold_id: id, task_id: "" });
    setTasks(id ? await loadChangeTasks(id) : []);
  }

  function submit() {
    const fd = new FormData();
    const { est_hours, ...rest } = v;
    fd.set(
      "payload",
      JSON.stringify({
        ...rest,
        id: v.id ?? "",
        tryout_round: v.type === "tryout_issue" ? v.tryout_round : "",
        defect_type_id: v.type === "defect" ? v.defect_type_id : "",
        est_minutes: est_hours === "" ? "" : Math.round(Number(est_hours) * 60),
        est_cost: v.est_cost === "" ? "" : Math.round(Number(v.est_cost)),
        bill_amount: v.billable && v.bill_amount !== "" ? Math.round(Number(v.bill_amount)) : "",
        billed: v.billable && v.billed,
      }),
    );
    startTransition(() => action(fd));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("changes.mold")} htmlFor="ch-mold" required hint={props.moldLocked ? t("changes.moldLocked") : undefined}>
            <Select id="ch-mold" value={v.mold_id} onChange={(e) => void changeMold(e.target.value)} disabled={props.moldLocked} required>
              <option value="">{t("changes.selectMold")}</option>
              {props.molds.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("changes.type")} htmlFor="ch-type" required>
              <Select id="ch-type" value={v.type} onChange={(e) => set({ type: e.target.value as ChangeType })}>
                {CHANGE_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.changeType.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {v.type === "tryout_issue" ? (
              <Field label={t("changes.tryoutRound")} htmlFor="ch-round" required>
                <Input
                  id="ch-round"
                  type="number"
                  min={1}
                  max={99}
                  step={1}
                  inputMode="numeric"
                  className="num"
                  value={v.tryout_round}
                  onChange={(e) => set({ tryout_round: num(e.target.value) })}
                  required
                />
              </Field>
            ) : v.type === "defect" ? (
              <Field label={t("changes.defectType")} htmlFor="ch-defect">
                <Select id="ch-defect" value={v.defect_type_id} onChange={(e) => set({ defect_type_id: e.target.value })}>
                  <option value="">{t("common.none")}</option>
                  {props.defectTypes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label={t("changes.revision")} htmlFor="ch-revision">
                <Input id="ch-revision" value={v.revision} onChange={(e) => set({ revision: e.target.value })} placeholder="R2" />
              </Field>
            )}
          </div>
          <div className="md:col-span-2">
            <Field label={t("changes.titleField")} htmlFor="ch-title" required>
              <Input id="ch-title" value={v.title} onChange={(e) => set({ title: e.target.value })} required maxLength={200} />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label={t("changes.descriptionField")} htmlFor="ch-description">
              <textarea id="ch-description" rows={3} className={cx(inputClass, "py-2")} value={v.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("changes.requester")} htmlFor="ch-requester">
              <Select id="ch-requester" value={v.requester} onChange={(e) => set({ requester: e.target.value as ChangeRequester })}>
                {CHANGE_REQUESTERS.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.changeRequester.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("changes.requestedOn")} htmlFor="ch-date" required>
              <Input id="ch-date" type="date" value={v.requested_on} onChange={(e) => set({ requested_on: e.target.value })} required />
            </Field>
          </div>
          <Field label={t("changes.task")} htmlFor="ch-task" hint={t("changes.taskHelp")}>
            <Select id="ch-task" value={v.task_id} onChange={(e) => set({ task_id: e.target.value })} disabled={!v.mold_id}>
              <option value="">{v.mold_id ? t("common.none") : t("changes.pickMoldFirst")}</option>
              {tasks.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </Select>
          </Field>
          {(v.type === "defect" || v.type === "tryout_issue") && (
            <Field label={t("changes.revision")} htmlFor="ch-revision">
              <Input id="ch-revision" value={v.revision} onChange={(e) => set({ revision: e.target.value })} placeholder="R2" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("changes.estHours")} htmlFor="ch-est-hours">
              <Input id="ch-est-hours" type="number" min={0} step="0.5" inputMode="decimal" className="num" value={v.est_hours} onChange={(e) => set({ est_hours: num(e.target.value) })} />
            </Field>
            <Field label={t("changes.estCost")} htmlFor="ch-est-cost">
              <Input id="ch-est-cost" type="number" min={0} step={1} inputMode="numeric" className="num" value={v.est_cost} onChange={(e) => set({ est_cost: num(e.target.value) })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("changes.status")} htmlFor="ch-status">
              <Select id="ch-status" value={v.status} onChange={(e) => set({ status: e.target.value as ChangeStatus })}>
                {CHANGE_STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.changeStatus.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("changes.assignee")} htmlFor="ch-assignee">
              <Select id="ch-assignee" value={v.assignee_user_id} onChange={(e) => set({ assignee_user_id: e.target.value })}>
                <option value="">{t("common.none")}</option>
                {props.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-end gap-5">
          <label className="flex min-h-11 items-center gap-2 text-[15px] font-semibold">
            <input type="checkbox" id="ch-billable" className="h-5 w-5" checked={v.billable} onChange={(e) => set({ billable: e.target.checked })} />
            {t("changes.billable")}
          </label>
          {v.billable && (
            <>
              <div className="w-48">
                <Field label={t("changes.billAmount")} htmlFor="ch-bill-amount">
                  <Input
                    id="ch-bill-amount"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    className="num"
                    value={v.bill_amount}
                    onChange={(e) => set({ bill_amount: num(e.target.value) })}
                  />
                </Field>
              </div>
              <label className="flex min-h-11 items-center gap-2 text-[15px]">
                <input type="checkbox" id="ch-billed" className="h-5 w-5" checked={v.billed} onChange={(e) => set({ billed: e.target.checked })} />
                {t("changes.billed")}
              </label>
            </>
          )}
        </div>
        <p className="mt-2 text-[13px] text-slate-500">{t("changes.billHelp")}</p>
      </Card>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
        <Link href={props.cancelHref} className={buttonClass("secondary")}>
          {t("common.cancel")}
        </Link>
      </div>
    </form>
  );
}
