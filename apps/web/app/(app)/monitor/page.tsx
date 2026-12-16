import type { Metadata } from "next";
import Link from "next/link";
import { dDayLabel, daysBetween, type StageCell } from "@mes/core";
import { AutoRefresh } from "@/components/auto-refresh";
import { elapsedText, stateColor } from "@/components/equipment/state";
import { SignalDot } from "@/components/status";
import { Alert, Card, CardTitle, PageHeader, cx } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getMonitor } from "@/lib/data/monitor";
import { kstToday, nowMs, shortDate } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.monitor") };
export const instant = false;

const cellClass: Record<StageCell, string> = {
  done: "bg-ok",
  late: "bg-bad",
  active: "bg-brand-500 animate-pulse",
  waiting: "bg-slate-300",
};

function Kpi({ label, value, tone, testId }: { label: string; value: string; tone?: "bad"; testId: string }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-sm font-semibold text-slate-600">{label}</p>
      <p className={cx("mt-1 text-3xl font-bold num", tone === "bad" ? "text-bad" : "text-slate-900")} data-testid={testId}>
        {value}
      </p>
    </Card>
  );
}

/** S80 생산현황 모니터링 (금액 없음, TV 모드는 나중에 — D-039) */
export default async function MonitorPage() {
  const ctx = await requireMember();
  const now = nowMs();
  const today = kstToday();
  const m = await getMonitor(ctx.company.id, calendarOf(ctx.company), today, now);
  const cols = `minmax(9rem,1.4fr) repeat(${m.stages.length}, minmax(2.5rem,1fr)) 4rem 4.5rem`;

  return (
    <>
      <PageHeader title={t("nav.monitor")} description={t("monitor.description")} actions={<AutoRefresh />} />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label={t("monitor.kpi.inProgress")} value={t("monitor.unitMold", { n: m.kpi.inProgress })} testId="kpi-in-progress" />
        <Kpi label={t("monitor.kpi.dueThisWeek")} value={t("monitor.unitMold", { n: m.kpi.dueThisWeek })} testId="kpi-due-week" />
        <Kpi label={t("monitor.kpi.late")} value={t("monitor.unitMold", { n: m.kpi.late })} tone={m.kpi.late > 0 ? "bad" : undefined} testId="kpi-late" />
        <Kpi label={t("monitor.kpi.workingPeople")} value={t("monitor.unitPeople", { n: m.kpi.workingPeople })} testId="kpi-working" />
        <Kpi
          label={t("monitor.kpi.avgUtilization")}
          value={m.kpi.avgUtilization === null ? t("monitor.holiday") : `${m.kpi.avgUtilization}%`}
          testId="kpi-utilization"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="p-4">
          <CardTitle
            action={
              <span className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                {(["done", "active", "waiting", "late"] as const).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className={cx("h-3 w-3 rounded-sm", cellClass[k])} aria-hidden />
                    {t(`monitor.cell.${k}`)}
                  </span>
                ))}
              </span>
            }
          >
            {t("monitor.board")}
          </CardTitle>
          <p className="mb-3 text-sm text-slate-500">{t("monitor.boardHelp")}</p>
          {m.molds.length === 0 ? (
            <Alert>{t("monitor.emptyMolds")}</Alert>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[40rem]" role="table" aria-label={t("monitor.board")} data-testid="mold-board">
                <div role="row" className="grid items-end gap-1 border-b border-slate-200 pb-1 text-xs font-semibold text-slate-600" style={{ gridTemplateColumns: cols }}>
                  <span role="columnheader">{t("monitor.mold")}</span>
                  {m.stages.map((s) => (
                    <span key={s} role="columnheader" className="text-center">
                      {t(`monitor.stage.${s}`)}
                    </span>
                  ))}
                  <span role="columnheader" className="text-right">{t("monitor.progress")}</span>
                  <span role="columnheader" className="text-right">{t("monitor.due")}</span>
                </div>
                {m.molds.map((mold) => {
                  const days = mold.dueDate ? daysBetween(today, mold.dueDate) : null;
                  return (
                    <Link
                      key={mold.id}
                      href={`/molds/${mold.id}`}
                      role="row"
                      data-testid="monitor-row"
                      data-mold={mold.moldNo}
                      className="grid items-center gap-1 rounded-md py-1.5 hover:bg-slate-50"
                      style={{ gridTemplateColumns: cols }}
                    >
                      <span role="cell" className="flex min-w-0 items-center gap-2">
                        <SignalDot signal={mold.signal} />
                        <span className="min-w-0">
                          <span className="block truncate font-bold text-slate-900">{mold.moldNo}</span>
                          <span className="block truncate text-xs text-slate-500">{mold.name}</span>
                        </span>
                      </span>
                      {m.stages.map((s) => {
                        const c = mold.cells[s] ?? null;
                        const label = `${t(`monitor.stage.${s}`)}: ${t(`monitor.cell.${c ?? "none"}`)}`;
                        return (
                          <span key={s} role="cell" className="flex justify-center" title={label}>
                            {c ? (
                              <span data-stage={s} data-cell={c} aria-label={label} className={cx("h-6 w-full max-w-12 rounded", cellClass[c])} />
                            ) : (
                              <span aria-label={label} className="h-6 w-full max-w-12 rounded border border-dashed border-slate-200" />
                            )}
                          </span>
                        );
                      })}
                      <span role="cell" className="text-right text-sm font-semibold text-slate-800 num">
                        {mold.progress}%
                      </span>
                      <span role="cell" className="text-right text-sm num">
                        {mold.dueDate === null || days === null ? (
                          <span className="text-slate-400">{t("monitor.noDue")}</span>
                        ) : (
                          <span title={shortDate(mold.dueDate, today)} className={cx("font-semibold", days < 0 ? "text-bad" : days <= 3 ? "text-warn" : "text-slate-700")}>
                            {dDayLabel(today, mold.dueDate)}
                          </span>
                        )}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <CardTitle>{t("monitor.working")}</CardTitle>
          {m.working.length === 0 ? (
            <p className="text-slate-500">{t("monitor.workingEmpty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="working-list">
              {m.working.map((w) => (
                <li key={w.logId} className="flex items-start justify-between gap-3 py-2" data-testid="working-item">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">{w.workerName}</p>
                    <p className="truncate text-sm text-slate-700">
                      <Link href={`/molds/${w.moldId}`} className="font-semibold hover:underline">
                        {w.moldNo}
                      </Link>{" "}
                      · {w.processName}
                    </p>
                    <p className="truncate text-xs text-slate-500">{w.equipmentName ?? t("monitor.noEquipment")}</p>
                  </div>
                  <span className={cx("shrink-0 text-sm num", w.paused ? "font-semibold text-warn" : "text-slate-600")}>
                    {w.paused ? t("monitor.paused") : elapsedText(w.startedAt, now)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-5 p-4">
        <CardTitle>{t("monitor.equipmentStrip")}</CardTitle>
        {m.equipment.length === 0 ? (
          <p className="text-slate-500">{t("monitor.equipmentEmpty")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2" data-testid="equipment-strip">
            {m.equipment.map((e) => (
              <li key={e.id}>
                <Link
                  href={`/equipment/${e.id}`}
                  data-code={e.code}
                  title={`${e.name} · ${t(`equipment.state.${e.state}`)}`}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 hover:shadow-sm"
                >
                  <span className={cx("h-4 w-4 rounded-sm", stateColor[e.state], e.state === "running" && "animate-pulse")} aria-hidden />
                  <span className="text-sm font-semibold text-slate-800">{e.name}</span>
                  <span className="text-xs text-slate-500" data-state={e.state}>
                    {t(`equipment.state.${e.state}`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
