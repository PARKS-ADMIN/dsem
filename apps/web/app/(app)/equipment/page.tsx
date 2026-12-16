import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { StateBadge, elapsedText } from "@/components/equipment/state";
import { Alert, Card, PageHeader, buttonClass, cx } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getEquipmentBoard } from "@/lib/data/equipment";
import { hoursText, kstTime, nowMs } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.equipment") };
export const instant = false;

/** S50 설비 현황 */
export default async function EquipmentPage() {
  const ctx = await requireMember();
  const now = nowMs();
  const board = await getEquipmentBoard(ctx.company.id, calendarOf(ctx.company), now);

  return (
    <>
      <PageHeader
        title={t("nav.equipment")}
        description={t("equipment.description")}
        actions={
          ctx.role === "admin" ? (
            <Link href="/settings/equipment" className={buttonClass("primary")}>
              {t("equipment.addEquipment")}
            </Link>
          ) : undefined
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Card className="flex items-baseline gap-3 px-5 py-3">
          <span className="text-2xl font-bold text-slate-900 num" data-testid="running-count">
            {t("equipment.summaryRunning", { n: board.running, total: board.total })}
          </span>
        </Card>
        <Card className="flex items-baseline gap-3 px-5 py-3">
          <span className="text-sm font-semibold text-slate-600">{t("equipment.summaryRate")}</span>
          <span className="text-2xl font-bold text-slate-900 num">{board.avgUtilization === null ? t("equipment.holiday") : `${board.avgUtilization}%`}</span>
        </Card>
        <div className="ml-auto">
          <AutoRefresh />
        </div>
      </div>

      {board.cards.length === 0 ? (
        <Alert>{t("equipment.empty")}</Alert>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-label={t("nav.equipment")}>
          {board.cards.map((c) => (
            <li key={c.id}>
              <Link
                href={`/equipment/${c.id}`}
                data-testid="equipment-card"
                data-code={c.code}
                className={cx(
                  "flex h-full flex-col gap-3 rounded-xl border-2 bg-white p-4 shadow-sm transition hover:shadow-md",
                  c.state === "running" ? "border-green-300" : c.state === "stopped" ? "border-red-300" : "border-slate-200",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-lg font-bold text-slate-900">{c.name}</p>
                    <p className="font-mono text-xs text-slate-500">
                      {c.code} · {t(`enums.equipmentType.${c.type}`)}
                    </p>
                  </div>
                  <StateBadge state={c.state} />
                </div>

                <div className="min-h-12 flex-1 text-[15px]">
                  {c.state === "stopped" && c.stopReason ? (
                    <p className="font-semibold text-bad">
                      {c.stopReason}
                      {c.stopSince && <span className="ml-1 font-normal text-slate-500">· {t("equipment.since", { time: kstTime(c.stopSince) })}</span>}
                    </p>
                  ) : null}
                  {c.jobs.length === 0
                    ? c.state !== "stopped" && <p className="text-slate-400">{t("equipment.noJob")}</p>
                    : c.jobs.map((j) => (
                        <p key={j.logId} className="leading-snug">
                          <span className="font-semibold text-slate-900">{j.moldNo}</span> <span className="text-slate-700">{j.processName}</span>
                          <br />
                          <span className="text-sm text-slate-500">
                            {j.workerName} · {j.paused ? t("equipment.paused") : elapsedText(j.startedAt, now)}
                          </span>
                        </p>
                      ))}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm">
                  <span className="text-slate-600">
                    {t("equipment.todayRate")}{" "}
                    <strong className="text-base text-slate-900 num">{c.utilization === null ? "–" : `${c.utilization}%`}</strong>
                    {c.utilization !== null && c.utilization > 100 && <span className="ml-1 text-xs text-warn">{t("equipment.overtime")}</span>}
                    <span className="ml-1 text-xs text-slate-400">({hoursText(c.runMinutes)}h)</span>
                  </span>
                  {c.source && (
                    <span className="text-xs text-slate-500" title={t("equipment.sourceTitle", { source: t(`equipment.source.${c.source}`) })}>
                      {t(`equipment.source.${c.source}`)}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
