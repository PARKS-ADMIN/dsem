import type { RatePeriod } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { CopyCode } from "@/components/equipment/copy-code";
import { DowntimeForm } from "@/components/equipment/downtime-form";
import { EquipmentInfoForm } from "@/components/equipment/info-form";
import { StateBadge, elapsedText } from "@/components/equipment/state";
import { Card, CardTitle, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getDowntimeReasons, getEquipmentDetail } from "@/lib/data/equipment";
import { getRates } from "@/lib/data/settings";
import { hoursText, kstTime, nowMs, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.equipment") };
export const instant = false;

const PERIODS: RatePeriod[] = ["day", "week", "month"];
const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

function bucketLabel(period: RatePeriod, from: string, first: boolean) {
  const m = Number(from.slice(5, 7));
  const d = Number(from.slice(8, 10));
  if (period === "month") return `${m}월`;
  if (period === "week") return `${m}/${d}`;
  // 일: 칸이 좁아 날짜만. 첫 칸과 1일에만 월을 붙인다
  return first || d === 1 ? `${m}/${d}` : String(d);
}

/** S51 설비 상세 */
export default async function EquipmentDetailPage({ params, searchParams }: PageProps<"/equipment/[id]">) {
  const ctx = await requireMember();
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const period: RatePeriod = sp.period === "week" || sp.period === "month" ? sp.period : "day";
  const edit = canEdit(ctx.role);
  const showMoney = ctx.role !== "worker";
  const now = nowMs();

  const rates = showMoney ? await getRates(ctx.company.id) : new Map<string, number>();
  const rate = rates.get(`equipment:${id}`) ?? null;
  const [d, reasons] = await Promise.all([
    getEquipmentDetail(ctx.company.id, id, calendarOf(ctx.company), period, rate, now),
    edit ? getDowntimeReasons(ctx.company.id) : Promise.resolve([]),
  ]);
  if (!d) notFound();
  const e = d.equipment;
  const span = d.axis.end - d.axis.start;
  const hours: number[] = [];
  for (let h = d.axis.start; h <= d.axis.end; h += 3_600_000) hours.push(h);
  const maxPct = Math.max(100, ...d.buckets.map((b) => b.pct ?? 0));
  const maxRank = Math.max(1, ...d.ranking.map((r) => r.minutes));

  return (
    <>
      <div className="mb-2">
        <Link href="/equipment" className="text-sm font-semibold text-brand-600 hover:underline">
          ← {t("equipment.back")}
        </Link>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{e.name}</h1>
        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-sm text-slate-600">{e.code}</span>
        <StateBadge state={d.state} large />
        {d.source && <span className="text-sm text-slate-500">{t("equipment.sourceTitle", { source: t(`equipment.source.${d.source}`) })}</span>}
        <div className="ml-auto flex items-center gap-3">
          <AutoRefresh />
          <CopyCode code={e.code} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* 지금 상태 + 기본정보 */}
        <Card className="lg:col-span-1">
          <CardTitle>{t("equipment.now")}</CardTitle>
          {d.openDowntime && (
            <p className="mb-2 font-semibold text-bad">
              {t("equipment.downtime.open", { reason: d.openDowntime.reason, time: kstTime(d.openDowntime.since, d.today) })}
            </p>
          )}
          {d.jobs.length === 0 ? (
            <p className="text-slate-400">{t("equipment.noJob")}</p>
          ) : (
            <ul className="space-y-2">
              {d.jobs.map((j) => (
                <li key={j.logId}>
                  <Link href={`/molds/${j.moldId}`} className="font-semibold text-brand-700 hover:underline">
                    {j.moldNo}
                  </Link>{" "}
                  {j.processName}
                  <br />
                  <span className="text-sm text-slate-500">
                    {j.workerName} · {j.paused ? t("equipment.paused") : elapsedText(j.startedAt, now)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-6 mb-2 text-base font-bold text-slate-900">{t("equipment.info")}</h3>
          <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-[15px]">
            <dt className="text-slate-500">{t("equipment.type")}</dt>
            <dd>{t(`enums.equipmentType.${e.type}`)}</dd>
            <dt className="text-slate-500">{t("equipment.maker")}</dt>
            <dd>{e.maker ?? "–"}</dd>
            <dt className="text-slate-500">{t("equipment.model")}</dt>
            <dd>{e.model ?? "–"}</dd>
            <dt className="text-slate-500">{t("equipment.installedOn")}</dt>
            <dd>{e.installed_on ?? "–"}</dd>
            {showMoney && (
              <>
                <dt className="text-slate-500">{t("equipment.rate")}</dt>
                <dd>{d.rate === null ? t("equipment.rateDefault") : `${won(d.rate)}${t("common.won")}`}</dd>
              </>
            )}
            <dt className="text-slate-500">{t("equipment.code")}</dt>
            <dd className="font-mono">{e.code}</dd>
          </dl>
          {edit && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold text-brand-600">{t("common.edit")}</summary>
              <div className="mt-3">
                <EquipmentInfoForm id={e.id} name={e.name} maker={e.maker} model={e.model} installedOn={e.installed_on} />
              </div>
            </details>
          )}
        </Card>

        <div className="space-y-5 lg:col-span-2">
          {/* 오늘 타임라인 */}
          <Card>
            <CardTitle
              action={
                <span className="text-sm text-slate-600">
                  {t("equipment.todaySum", { run: `${hoursText(d.todayRun)}h`, load: `${hoursText(d.todayLoad)}h` })} ·{" "}
                  {d.todayRunSource === "api" ? t("equipment.fromEvents") : t("equipment.fromLogs")}
                </span>
              }
            >
              {t("equipment.timeline")}
            </CardTitle>
            <div className="relative h-10 overflow-hidden rounded-lg bg-slate-100" data-testid="timeline">
              {d.timeline.map((s, i) => (
                <div
                  key={i}
                  data-kind={s.kind}
                  title={`${t(s.kind === "run" ? "equipment.legendRun" : "equipment.legendStop")} ${kstTime(new Date(s.start).toISOString())}~${kstTime(new Date(s.end).toISOString())}`}
                  className={cx("absolute inset-y-0", s.kind === "run" ? "bg-ok" : "bg-bad")}
                  style={{ left: `${((s.start - d.axis.start) / span) * 100}%`, width: `${Math.max(0.3, ((s.end - s.start) / span) * 100)}%` }}
                />
              ))}
            </div>
            <div className="relative mt-1 h-5 text-[11px] text-slate-500" aria-hidden>
              {hours.map((h, i) => (
                <span key={h} className="absolute -translate-x-1/2" style={{ left: `${((h - d.axis.start) / span) * 100}%` }}>
                  {i % 2 === 0 ? kstTime(new Date(h).toISOString()).slice(0, 2) : ""}
                </span>
              ))}
            </div>
            <div className="mt-2 flex gap-4 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-ok" />
                {t("equipment.legendRun")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-bad" />
                {t("equipment.legendStop")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-slate-200" />
                {t("equipment.legendIdle")}
              </span>
            </div>
          </Card>

          {/* 가동률 + 비가동 사유 */}
          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardTitle
                action={
                  <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={t("equipment.rateChart")}>
                    {PERIODS.map((p) => (
                      <Link
                        key={p}
                        href={`/equipment/${id}${p === "day" ? "" : `?period=${p}`}`}
                        aria-current={period === p ? "page" : undefined}
                        className={cx("inline-flex min-h-9 items-center px-3 text-sm font-semibold", period === p ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50")}
                      >
                        {t(`equipment.period.${p}`)}
                      </Link>
                    ))}
                  </div>
                }
              >
                {t("equipment.rateChart")}
              </CardTitle>
              <p className="mb-2 text-[13px] text-slate-500">{t(`equipment.periodRange.${period}`)}</p>
              <div className="flex h-40 items-end gap-1" data-testid="rate-chart">
                {d.buckets.map((b) => (
                  <div key={b.from} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${b.from}~${b.to}: ${b.pct === null ? t("equipment.holiday") : `${b.pct}%`}`}>
                    <span className="mb-0.5 text-[10px] text-slate-600 num">{b.pct === null ? "" : Math.round(b.pct)}</span>
                    <div
                      className={cx("w-full rounded-t", b.pct === null ? "bg-slate-100" : (b.pct ?? 0) > 100 ? "bg-warn" : "bg-brand-500")}
                      style={{ height: b.pct === null ? "2px" : `${Math.max(2, ((b.pct ?? 0) / maxPct) * 100)}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex gap-1 text-[10px] text-slate-500">
                {d.buckets.map((b, i) => (
                  <span key={b.from} className="min-w-0 flex-1 whitespace-nowrap text-center">
                    {bucketLabel(period, b.from, i === 0)}
                  </span>
                ))}
              </div>
            </Card>

            <Card>
              <CardTitle>{t("equipment.ranking")}</CardTitle>
              <p className="mb-2 text-[13px] text-slate-500">{t(`equipment.periodRange.${period}`)}</p>
              {d.ranking.length === 0 ? (
                <p className="text-slate-400">{t("equipment.rankingEmpty")}</p>
              ) : (
                <ol className="space-y-2" data-testid="ranking">
                  {d.ranking.map((r) => (
                    <li key={r.reason}>
                      <div className="flex justify-between text-sm">
                        <span className="font-semibold text-slate-800">{r.reason}</span>
                        <span className="text-slate-600 num">{hoursText(r.minutes)}h</span>
                      </div>
                      <div className="mt-0.5 h-2.5 rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-bad" style={{ width: `${(r.minutes / maxRank) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>

          {edit && (
            <Card>
              <CardTitle>{t("equipment.downtime.register")}</CardTitle>
              <DowntimeForm
                equipmentId={e.id}
                reasons={reasons}
                open={
                  d.openDowntime
                    ? { id: d.openDowntime.id, label: t("equipment.downtime.open", { reason: d.openDowntime.reason, time: kstTime(d.openDowntime.since, d.today) }) }
                    : null
                }
              />
            </Card>
          )}
        </div>
      </div>

      {/* 최근 작업일보 */}
      <Card className="mt-5">
        <CardTitle>{t("equipment.recent")}</CardTitle>
        {d.recent.length === 0 ? (
          <p className="text-slate-400">{t("equipment.recentEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="border-b border-slate-200 text-left text-sm text-slate-500">
                  {(["worker", "mold", "process", "start", "end", "minutes", "result"] as const).map((k) => (
                    <th key={k} className="whitespace-nowrap px-2 py-2 font-semibold">
                      {t(`equipment.col.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.recent.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100">
                    <td className="px-2 py-2">{r.workerName}</td>
                    <td className="px-2 py-2">
                      <Link href={`/molds/${r.moldId}`} className="font-semibold text-brand-700 hover:underline">
                        {r.moldNo}
                      </Link>
                    </td>
                    <td className="px-2 py-2">{r.processName}</td>
                    <td className="whitespace-nowrap px-2 py-2 num">{kstTime(r.startedAt, d.today)}</td>
                    <td className="whitespace-nowrap px-2 py-2 num">{r.endedAt ? kstTime(r.endedAt, d.today) : <span className="font-semibold text-ok">{t("equipment.running")}</span>}</td>
                    <td className="px-2 py-2 num">{r.workMinutes === null ? "–" : `${hoursText(r.workMinutes)}h`}</td>
                    <td className="px-2 py-2">{r.result ? t(`shop.finish.results.${r.result}`) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 연동 */}
      <Card className="mt-5">
        <CardTitle>{t("equipment.link")}</CardTitle>
        {d.lastEvents.length === 0 ? (
          <p className="text-[15px] text-slate-500">{t("equipment.linkNone")}</p>
        ) : (
          <>
            <p className="mb-3 text-[15px] text-slate-700">{t("equipment.linkLast", { time: kstTime(d.lastEvents[0].receivedAt, d.today) })}</p>
            <h3 className="mb-2 text-sm font-semibold text-slate-600">{t("equipment.linkRecent")}</h3>
            <table className="w-full text-[15px]">
              <thead>
                <tr className="border-b border-slate-200 text-left text-sm text-slate-500">
                  {(["event", "value", "program", "occurred", "received"] as const).map((k) => (
                    <th key={k} className="px-2 py-2 font-semibold">
                      {t(`equipment.eventCol.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.lastEvents.map((x, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="px-2 py-1.5">{t(`equipment.event.${x.event}`)}</td>
                    <td className="px-2 py-1.5">{x.value ?? "–"}</td>
                    <td className="px-2 py-1.5 font-mono text-sm">{x.program ?? "–"}</td>
                    <td className="px-2 py-1.5 num">{kstTime(x.occurredAt, d.today)}</td>
                    <td className="px-2 py-1.5 num">{kstTime(x.receivedAt, d.today)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
    </>
  );
}
