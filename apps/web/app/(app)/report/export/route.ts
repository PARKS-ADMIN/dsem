import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getReport } from "@/lib/data/report";
import { toCsv } from "@/lib/filters";
import { kstToday, nowMs } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { readReportFilters } from "@/lib/report-filters";
import { periodLabel, summaryLines } from "@/lib/report-summary";
import { CHANGE_TYPES } from "@/lib/types";

const ratio = (v: number | null) => (v == null ? "" : Math.round(v * 1000) / 10);

/** S90 [엑셀 내려받기] — KPI·그림의 숫자를 구역별로 한 파일에 */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const f = readReportFilters(Object.fromEntries(request.nextUrl.searchParams.entries()));
  const today = kstToday();
  const db = await createClient();
  const { data: company } = await db.from("companies").select("work_start,work_end,lunch_start,lunch_end,work_days").eq("id", m.company_id).single();
  if (!company) return new Response(t("common.noPermission"), { status: 403 });
  const r = await getReport(m.company_id, calendarOf(company), f.kind, today, f, nowMs());
  const k = r.kpi;
  const blank: (string | number | null)[] = [];
  const section = (title: string) => [`[${title}]`];
  const rows: (string | number | null | undefined)[][] = [
    [t("report.title"), periodLabel(r), `${r.period.from} ~ ${r.period.to}`],
    blank,
    section(t("report.summary")),
    ...summaryLines(r).map((l) => [l]),
    blank,
    section(t("report.csv.kpi")),
    [t("report.csv.item"), t("report.csv.cur"), t("report.csv.prev"), t("report.csv.vsPrev"), t("report.csv.yoy"), t("report.csv.vsYoy")],
    [t("report.kpi.sales"), k.sales.cur, k.sales.prev, ratio(k.sales.vsPrev), k.sales.yoy, ratio(k.sales.vsYoy)],
    [t("report.kpi.orders"), k.orders.cur, k.orders.prev, ratio(k.orders.vsPrev), k.orders.yoy, ratio(k.orders.vsYoy)],
    [t("report.kpi.backlog"), k.backlog],
    [t("report.kpi.receivable"), k.receivable],
    [t("report.csv.inProgress"), k.inProgress],
    [t("report.csv.late"), k.late.length, k.late.map((x) => x.moldNo).join(" ")],
    [t("report.kpi.delivery") + " (%)", ratio(k.delivery.cur), ratio(k.delivery.prev), ratio(k.delivery.vsPrev), ratio(k.delivery.yoy), ratio(k.delivery.vsYoy)],
    [t("report.kpi.util") + " (%)", k.utilization.cur, k.utilization.prev, ratio(k.utilization.vsPrev), k.utilization.yoy, ratio(k.utilization.vsYoy)],
    [t("report.kpi.costRatio") + " (%)", ratio(k.costRatio.cur), ratio(k.costRatio.prev), ratio(k.costRatio.vsPrev), ratio(k.costRatio.yoy), ratio(k.costRatio.vsYoy)],
    blank,
    section(t("report.chart.monthly")),
    [t("report.csv.month"), t("report.kpi.sales"), t("report.kpi.orders")],
    ...r.monthly.months.map((mo, i) => [mo, r.monthly.sales[i], r.monthly.orders[i]]),
    blank,
    section(t("report.chart.customers")),
    [t("orders.customer"), t("report.kpi.sales"), t("report.csv.share")],
    ...r.customers.map((c) => [c.name, c.supply, ratio(c.share)]),
    blank,
    section(t("report.chart.profit")),
    [t("molds.moldNo"), t("molds.name"), t("report.csv.contract"), t("report.csv.forecast"), t("report.csv.profit")],
    ...[...r.profit.top, ...r.profit.bottom].map((p) => [p.moldNo, p.moldName, p.contract, p.forecast, p.profit]),
    blank,
    section(t("report.chart.util")),
    [t("report.csv.equipment"), t("report.csv.runH"), t("report.csv.loadH"), "%"],
    ...r.utilization.map((u) => [u.name, Math.round(u.run / 6) / 10, Math.round(u.load / 6) / 10, u.pct]),
    blank,
    section(t("report.chart.changes")),
    [t("report.csv.month"), ...CHANGE_TYPES.map((c) => t(`enums.changeType.${c}`)), t("report.csv.total")],
    ...r.changes.rows.map((x) => [x.month, ...CHANGE_TYPES.map((c) => x.counts[c]), x.total]),
  ];
  const csv = toCsv(rows[0].map(String), rows.slice(1));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="report-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`경영리포트-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
