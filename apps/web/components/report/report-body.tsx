import type { Report } from "@/lib/data/report";
import { t } from "@/lib/i18n";
import { summaryLines } from "@/lib/report-summary";
import { ChangeChart, CustomerChart, KpiGrid, MonthlyChart, Panel, ProfitChart, SummaryBox, UtilChart, Warnings } from "./parts";

/** S90 본문 — 화면과 인쇄(PDF)가 같이 쓴다. links=false 면 근거 링크 없이 그림만 */
export function ReportBody({ r, links, print }: { r: Report; links: boolean; print?: boolean }) {
  const { from, to } = r.period;
  const ch = r.changes.months;
  const changesHref = ch.length ? `/changes?from=${ch[0]}-01&to=${to}` : "/changes";
  const L = (h: string) => (links ? h : undefined);
  const charts = (
    <>
      <Panel title={t("report.chart.monthly")} href={L(`/sales?tab=monthly`)} testId="panel-monthly">
        <MonthlyChart r={r} />
      </Panel>
      <Panel title={t("report.chart.customers")} href={L(`/sales?tab=customers&from=${from}&to=${to}`)} testId="panel-customers">
        <CustomerChart r={r} />
      </Panel>
      <Panel title={t("report.chart.profit")} href={L("/costs?status=all")} testId="panel-profit">
        <ProfitChart r={r} links={links} />
      </Panel>
      <Panel title={t("report.chart.util")} href={L("/equipment")} testId="panel-util">
        <UtilChart r={r} links={links} />
      </Panel>
      <Panel title={t("report.chart.changes")} href={L(changesHref)} testId="panel-changes" className={print ? undefined : "lg:col-span-2"}>
        <ChangeChart r={r} />
      </Panel>
    </>
  );
  if (print)
    return (
      <>
        <section className="a4-page a4-landscape space-y-2" data-testid="print-page">
          <KpiGrid r={r} links={false} />
          <div className="grid grid-cols-2 gap-2">
            <SummaryBox lines={summaryLines(r)} />
            <Warnings r={r} links={false} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Panel title={t("report.chart.monthly")}>
              <MonthlyChart r={r} />
            </Panel>
            <Panel title={t("report.chart.customers")}>
              <CustomerChart r={r} />
            </Panel>
          </div>
        </section>
        <section className="a4-page a4-landscape" data-testid="print-page">
          <div className="grid grid-cols-3 gap-2">
            <Panel title={t("report.chart.profit")}>
              <ProfitChart r={r} links={false} />
            </Panel>
            <Panel title={t("report.chart.util")}>
              <UtilChart r={r} links={false} />
            </Panel>
            <Panel title={t("report.chart.changes")}>
              <ChangeChart r={r} />
            </Panel>
          </div>
        </section>
      </>
    );
  return (
    <div className="space-y-4">
      <KpiGrid r={r} links={links} />
      <SummaryBox lines={summaryLines(r)} />
      <Warnings r={r} links={links} />
      <div className="grid gap-4 lg:grid-cols-2">{charts}</div>
    </div>
  );
}
