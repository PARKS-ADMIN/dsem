import type { Metadata } from "next";
import { PrintToolbar } from "@/components/print-toolbar";
import { ReportBody } from "@/components/report/report-body";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getReport } from "@/lib/data/report";
import { kstToday, nowMs } from "@/lib/format";
import { t } from "@/lib/i18n";
import { readReportFilters } from "@/lib/report-filters";
import { periodLabel } from "@/lib/report-summary";

export const metadata: Metadata = { title: t("report.title") };
export const instant = false;

/** S90 PDF — A4 가로 2장 (인쇄 창에서 'PDF로 저장') */
export default async function ReportPrintPage({ searchParams }: PageProps<"/report/print">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readReportFilters(await searchParams);
  const r = await getReport(ctx.company.id, calendarOf(ctx.company), f.kind, kstToday(), f, nowMs());
  const title = `${t("report.title")} — ${periodLabel(r)}`;
  return (
    <div className="report-print">
      <style>{"@page { size: A4 landscape; margin: 8mm; }"}</style>
      <PrintToolbar title={title} />
      <div className="mx-auto w-[297mm] px-0 pt-4 text-slate-900 print:w-auto print:pt-0">
        <header className="mb-2 flex items-end justify-between border-b-2 border-slate-800 pb-1">
          <h2 className="text-xl font-extrabold">{title}</h2>
          <span className="text-xs">
            {ctx.company.name} · {r.period.from} ~ {r.period.to} · {t("report.printedOn", { date: r.today })}
          </span>
        </header>
      </div>
      <ReportBody r={r} links={false} print />
    </div>
  );
}
