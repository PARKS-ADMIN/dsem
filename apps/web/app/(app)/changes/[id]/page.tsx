import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AuditLink } from "@/components/audit-link";
import { ChangeForm } from "@/components/changes/change-form";
import { ChangeStatusBadge, ChangeTypeBadge } from "@/components/changes/change-status";
import { Alert, Badge, Button, Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { addReworkTask, completeChange } from "@/lib/actions/changes";
import { canEdit, requireMember } from "@/lib/auth";
import { getChange, getChangeFormOptions, getMoldTaskOptions } from "@/lib/data/changes";
import { getNames } from "@/lib/data/molds";
import { hoursText, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("changes.detailTitle") };
export const instant = false;

const hours = (m: number | null | undefined) => (m != null && m > 0 ? t("changes.hours", { n: hoursText(m) }) : "–");

/** S61 변경 상세 — 고치기, 재작업 공정 추가, 완료 처리, 변경 기록 */
export default async function ChangeDetailPage({ params, searchParams }: PageProps<"/changes/[id]">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const { id } = await params;
  const sp = await searchParams;
  const c = await getChange(ctx.company.id, id);
  if (!c) notFound();
  const edit = canEdit(ctx.role);
  const done = typeof sp.done === "string" ? sp.done : null;
  const error = typeof sp.error === "string" ? sp.error : null;
  const [opts, tasks, names] = await Promise.all([
    edit ? getChangeFormOptions(ctx.company.id) : Promise.resolve(null),
    edit ? getMoldTaskOptions(ctx.company.id, c.mold_id) : Promise.resolve([]),
    getNames([c.assignee_user_id ?? ""]),
  ]);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/changes" className="text-brand-700 hover:underline">
          ← {t("changes.title")}
        </Link>
        {" · "}
        <Link href={`/molds/${c.mold_id}?tab=changes`} className="text-brand-700 hover:underline">
          {t("changes.mold")} {c.moldNo}
        </Link>
      </p>
      <PageHeader title={`${c.change_no} · ${c.title}`} description={`${c.moldNo} ${c.moldName}`} actions={<AuditLink table="change_records" row={c.id} />} />
      {done && (
        <div className="mb-4">
          <Alert tone="ok">{t(`changes.doneMsg.${done === "rework" ? "rework" : done === "done" ? "done" : "saved"}`)}</Alert>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Alert tone="bad">{t(error === "rework" ? "changes.reworkFailed" : "changes.doneFailed")}</Alert>
        </div>
      )}
      {c.source_work_log_id && (
        <div className="mb-4">
          <Alert tone="info">
            {t("changes.fromShop")}{" "}
            <Link href={`/molds/${c.mold_id}?tab=work`} className="font-semibold underline">
              {t("changes.openLog")}
            </Link>
          </Alert>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Box label={t("changes.status")}>
          <ChangeStatusBadge status={c.status} />
        </Box>
        <Box label={t("changes.type")}>
          <ChangeTypeBadge type={c.type} round={c.tryout_round} />
        </Box>
        <Box label={t("changes.estActual")} testId="change-hours">
          <span className="num">
            {hours(c.est_minutes)} / {hours(c.actual.minutes)}
          </span>
        </Box>
        <Box label={t("changes.internalCost")} testId="change-cost">
          <span className="num">{c.actual.cost > 0 ? won(c.actual.cost) : "–"}</span>
          {c.est_cost != null && <span className="ml-1 text-xs font-normal text-slate-500">({t("changes.estShort")} {won(c.est_cost)})</span>}
        </Box>
        <Box label={t("changes.billColumn")}>
          {c.billable ? (
            <span className={c.billed ? "text-ok" : "text-bad"}>
              <span className="num">{c.bill_amount != null ? won(c.bill_amount) : "–"}</span> {c.billed ? t("changes.billedShort") : t("changes.unbilledShort")}
            </span>
          ) : (
            <span className="text-slate-400">{t("changes.notBillable")}</span>
          )}
        </Box>
      </div>

      <Card className="mb-4">
        <CardTitle>{t("changes.reworkTitle")}</CardTitle>
        <p className="-mt-2 mb-3 text-[14px] text-slate-600">{t("changes.reworkHelp")}</p>
        {c.rework.length === 0 ? (
          <p className="py-3 text-slate-500">{t("changes.reworkEmpty")}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-[15px]" data-testid="rework-table">
              <thead className="bg-slate-50 text-left text-sm text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">{t("changes.reworkSeq")}</th>
                  <th className="px-3 py-2 font-semibold">{t("changes.reworkProcess")}</th>
                  <th className="px-3 py-2 font-semibold">{t("changes.status")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t("changes.plannedHours")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t("changes.actualHours")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t("changes.internalCost")}</th>
                </tr>
              </thead>
              <tbody>
                {c.rework.map((x) => (
                  <tr key={x.id} className="border-t border-slate-100" data-testid="rework-row">
                    <td className="px-3 py-2 num">{x.seq}</td>
                    <td className="px-3 py-2 font-semibold">{x.processName}</td>
                    <td className="px-3 py-2">
                      <Badge tone={x.status === "done" ? "ok" : x.status === "in_progress" ? "info" : "neutral"}>{t(`enums.taskStatus.${x.status}`)}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right num">{hours(x.planned_minutes)}</td>
                    <td className="px-3 py-2 text-right num">{hours(x.minutes)}</td>
                    <td className="px-3 py-2 text-right num">{x.cost > 0 ? won(x.cost) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {edit && c.status !== "done" && opts && (
          <form action={addReworkTask} className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={c.id} />
            <div className="w-56">
              <Field label={t("changes.reworkProcess")} htmlFor="rw-process">
                <Select id="rw-process" name="process_id" required defaultValue="">
                  <option value="">{t("changes.selectProcess")}</option>
                  {opts.processes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="w-36">
              <Field label={t("changes.plannedHours")} htmlFor="rw-hours">
                <Input id="rw-hours" name="hours" type="number" min={0} step="0.5" inputMode="decimal" className="num" />
              </Field>
            </div>
            <Button type="submit" variant="secondary">
              {t("changes.addRework")}
            </Button>
          </form>
        )}
      </Card>

      {edit && opts ? (
        <>
          <ChangeForm
            cancelHref="/changes"
            molds={opts.molds.some((m) => m.id === c.mold_id) ? opts.molds : [{ id: c.mold_id, label: `${c.moldNo} ${c.moldName}` }, ...opts.molds]}
            tasks={tasks}
            defectTypes={opts.defectTypes}
            members={opts.members}
            moldLocked={c.rework.length > 0}
            initial={{
              id: c.id,
              mold_id: c.mold_id,
              type: c.type,
              title: c.title,
              description: c.description ?? "",
              requester: c.requester,
              requested_on: c.requested_on,
              tryout_round: c.tryout_round ?? "",
              task_id: c.task_id ?? "",
              defect_type_id: c.defect_type_id ?? "",
              revision: c.revision ?? "",
              est_hours: c.est_minutes != null ? Math.round((c.est_minutes / 60) * 10) / 10 : "",
              est_cost: c.est_cost ?? "",
              billable: c.billable,
              bill_amount: c.bill_amount ?? "",
              billed: c.billed,
              status: c.status,
              assignee_user_id: c.assignee_user_id ?? "",
            }}
          />
          {c.status !== "done" && (
            <form action={completeChange} className="mt-6 flex justify-end">
              <input type="hidden" name="id" value={c.id} />
              <Button type="submit">{t("changes.complete")}</Button>
            </form>
          )}
        </>
      ) : (
        <Card>
          <dl className="grid gap-3 text-[15px] sm:grid-cols-2">
            <Item label={t("changes.requester")}>{t(`enums.changeRequester.${c.requester}`)}</Item>
            <Item label={t("changes.requestedOn")}>{c.requested_on}</Item>
            <Item label={t("changes.revision")}>{c.revision ?? "–"}</Item>
            <Item label={t("changes.assignee")}>{c.assignee_user_id ? (names.get(c.assignee_user_id) ?? "–") : "–"}</Item>
            <div className="sm:col-span-2">
              <Item label={t("changes.descriptionField")}>
                <span className="whitespace-pre-wrap">{c.description ?? "–"}</span>
              </Item>
            </div>
          </dl>
        </Card>
      )}
    </>
  );
}

function Box({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-testid={testId}>
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 text-[17px] font-semibold">{children}</div>
    </div>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
