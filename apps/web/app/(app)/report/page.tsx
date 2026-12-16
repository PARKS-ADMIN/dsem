import { REPORT_PERIODS } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { ReportBody } from "@/components/report/report-body";
import { Button, Input, PageHeader, buttonClass, cx } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getReport } from "@/lib/data/report";
import { kstToday, nowMs } from "@/lib/format";
import { t } from "@/lib/i18n";
import { readReportFilters, reportQuery } from "@/lib/report-filters";
import { periodLabel } from "@/lib/report-summary";

export const metadata: Metadata = { title: t("report.title") };
export const instant = false;

/** S90 경영자 리포트 (PRD F9) — 숫자·그림을 누르면 같은 조건의 근거 화면으로 */
export default async function ReportPage({ searchParams }: PageProps<"/report">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readReportFilters(await searchParams);
  const r = await getReport(ctx.company.id, calendarOf(ctx.company), f.kind, kstToday(), f, nowMs());
  const q = reportQuery(f.kind === "custom" ? { kind: "custom", from: r.period.from, to: r.period.to } : f);

  return (
    <>
      <PageHeader
        title={t("report.title")}
        description={t("report.description")}
        actions={
          <>
            <a href={`/report/print${q}`} target="_blank" rel="noreferrer" className={buttonClass("secondary")} data-testid="report-pdf">
              <Printer className="h-4 w-4" /> {t("report.pdf")}
            </a>
            <a href={`/report/export${q}`} className={buttonClass("secondary")} data-testid="report-excel">
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={t("report.period")}>
          {REPORT_PERIODS.filter((k) => k !== "custom").map((k) => (
            <Link
              key={k}
              href={`/report?period=${k}`}
              aria-current={f.kind === k ? "true" : undefined}
              className={cx("px-3 py-2 text-sm font-semibold", f.kind === k ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50")}
              data-testid={`period-${k}`}
            >
              {t(`report.periods.${k}`)}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-center gap-1 text-sm text-slate-600">
          <input type="hidden" name="period" value="custom" />
          {t("report.periods.custom")}
          <Input type="date" name="from" required defaultValue={r.period.from} aria-label={t("report.from")} className="max-w-40" />~
          <Input type="date" name="to" required defaultValue={r.period.to} aria-label={t("report.to")} className="max-w-40" />
          <Button type="submit" variant="secondary">
            {t("report.apply")}
          </Button>
        </form>
        <p className="ml-auto text-sm text-slate-600" data-testid="period-label">
          <b className="text-slate-900">{periodLabel(r)}</b> ({r.period.from} ~ {r.period.to})
        </p>
      </div>
      <ReportBody r={r} links />
    </>
  );
}
