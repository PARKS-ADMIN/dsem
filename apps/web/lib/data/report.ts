import "server-only";
import {
  avgCostRatio,
  changeRate,
  countByMonthType,
  deliveryRate,
  inPeriod,
  monthsBack,
  previousPeriod,
  profitRanks,
  receivablesByCustomer,
  reportPeriod,
  salesByCustomer,
  salesByOrder,
  sumByMonth,
  sumInPeriod,
  yearAgo,
  type Period,
  type ReportPeriodKind,
  type WorkCalendar,
} from "@mes/core";
import { getUnbilled } from "@/lib/data/changes";
import { listCosts } from "@/lib/data/costs";
import { getUtilization, type UtilizationRow } from "@/lib/data/equipment";
import { getBacklog, listSales } from "@/lib/data/sales";
import { createClient } from "@/lib/supabase/server";
import { CHANGE_TYPES, type ChangeType, type MoldStatus } from "@/lib/types";

/*
 * S90 경영자 리포트 데이터 (PRD F9, 10.8). 모든 숫자는 다른 화면과 같은 계산을 다시 쓴다:
 * 매출·미수·잔고 = lib/data/sales, 원가 = listCosts, 가동률 = getUtilization, 미청구 = getUnbilled (D-051).
 */

export interface Compare {
  cur: number | null;
  prev: number | null;
  yoy: number | null;
  /** 증감률 (비율, null = 비교 불가) */
  vsPrev: number | null;
  vsYoy: number | null;
}
const cmp = (cur: number | null, prev: number | null, yoy: number | null): Compare => ({ cur, prev, yoy, vsPrev: changeRate(cur, prev), vsYoy: changeRate(cur, yoy) });

export interface LateMold {
  id: string;
  moldNo: string;
  dueDate: string | null;
}
export interface ProfitItem {
  moldId: string;
  moldNo: string;
  moldName: string;
  contract: number;
  forecast: number;
  profit: number;
}

export interface Report {
  kind: ReportPeriodKind;
  period: Period;
  prev: Period;
  yoy: Period;
  today: string;
  kpi: {
    sales: Compare;
    orders: Compare;
    backlog: number;
    receivable: number;
    inProgress: number;
    late: LateMold[];
    delivery: Compare & { onTime: number; total: number };
    utilization: Compare;
    costRatio: Compare & { count: number };
  };
  monthly: { months: string[]; sales: number[]; orders: number[] };
  customers: { name: string; supply: number; share: number }[];
  profit: { top: ProfitItem[]; bottom: ProfitItem[] };
  utilization: UtilizationRow[];
  changes: { months: string[]; rows: { month: string; counts: Record<ChangeType, number>; total: number }[] };
  warnings: {
    overCost: { moldId: string; moldNo: string; ratio: number }[];
    overdue: { customer: string; amount: number; days: number }[];
    unbilled: { amount: number; count: number };
  };
}

type MoldRaw = { id: string; mold_no: string; status: MoldStatus; due_date: string | null; delivered_on: string | null; signal: string | null };

export async function getReport(companyId: string, cal: WorkCalendar, kind: ReportPeriodKind, today: string, custom: { from?: string; to?: string } = {}, nowMs = Date.now()): Promise<Report> {
  const period = reportPeriod(kind, today, custom.from, custom.to);
  const prev = previousPeriod(kind, period);
  const yoy = yearAgo(period);
  const months = monthsBack(period.to, 12);
  const changeMonths = monthsBack(period.to, 6);
  const supabase = await createClient();

  const [sales, ordersRes, moldsRes, costs, utilCur, utilPrev, utilYoy, changesRes, unbilled] = await Promise.all([
    listSales(companyId),
    supabase.from("orders").select("id,order_date,amount,status").eq("company_id", companyId).neq("status", "cancelled").limit(5000),
    supabase.from("molds").select("id,mold_no,status,due_date,delivered_on,signal").eq("company_id", companyId).neq("status", "cancelled").limit(5000),
    listCosts(companyId, { status: "all" }, today),
    getUtilization(companyId, cal, period.from, period.to, nowMs),
    getUtilization(companyId, cal, prev.from, prev.to, nowMs),
    getUtilization(companyId, cal, yoy.from, yoy.to, nowMs),
    supabase
      .from("change_records")
      .select("requested_on,type")
      .eq("company_id", companyId)
      .gte("requested_on", `${changeMonths[0]}-01`)
      .lte("requested_on", period.to)
      .limit(5000),
    getUnbilled(companyId),
  ]);

  // 매출 (공급가, 취소 제외)
  const saleItems = sales.filter((s) => s.status === "normal").map((s) => ({ date: s.salesDate, amount: s.supply }));
  const orderItems = (ordersRes.data ?? []).map((o) => ({ date: o.order_date as string, amount: Number(o.amount) }));
  const byOrder = salesByOrder(sales);
  const backlog = (await getBacklog(companyId, byOrder)).reduce((s, r) => s + r.backlog, 0);
  const receivables = receivablesByCustomer(sales, today);
  const names = new Map(sales.map((s) => [s.customerId, s.customerName]));

  // 금형
  const molds = (moldsRes.data ?? []) as MoldRaw[];
  const live = molds.filter((m) => m.status !== "done" && m.status !== "delivered");
  const late = live
    .filter((m) => m.signal === "red")
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"))
    .map((m) => ({ id: m.id, moldNo: m.mold_no, dueDate: m.due_date }));
  const delivery = (p: Period) => deliveryRate(molds.map((m) => ({ due: m.due_date, delivered: m.delivered_on })), p);
  const dCur = delivery(period);

  // 원가율: 기간 안에 납품한 금형 (PRD 10.8)
  const deliveredOn = new Map(molds.map((m) => [m.id, m.delivered_on]));
  const ratioIn = (p: Period) => {
    const rows = costs.filter((c) => inPeriod(deliveredOn.get(c.moldId), p));
    return { ratio: avgCostRatio(rows), count: rows.filter((r) => r.contract > 0).length };
  };
  const rCur = ratioIn(period);

  // 금형별 예상 손익: 진행 중 + 기간 안 납품 (수주금액 있는 것만, D-063)
  const profitRows: ProfitItem[] = costs
    .filter((c) => c.contract > 0 && (!["done", "delivered"].includes(c.status) || inPeriod(deliveredOn.get(c.moldId), period)))
    .map((c) => ({ moldId: c.moldId, moldNo: c.moldNo, moldName: c.moldName, contract: c.contract, forecast: c.forecast, profit: c.contract - c.forecast }));

  return {
    kind,
    period,
    prev,
    yoy,
    today,
    kpi: {
      sales: cmp(sumInPeriod(saleItems, period), sumInPeriod(saleItems, prev), sumInPeriod(saleItems, yoy)),
      orders: cmp(sumInPeriod(orderItems, period), sumInPeriod(orderItems, prev), sumInPeriod(orderItems, yoy)),
      backlog,
      receivable: receivables.reduce((s, r) => s + r.balance, 0),
      inProgress: live.length,
      late,
      delivery: { ...cmp(dCur.rate, delivery(prev).rate, delivery(yoy).rate), onTime: dCur.onTime, total: dCur.total },
      utilization: cmp(utilCur.avg, utilPrev.avg, utilYoy.avg),
      costRatio: { ...cmp(rCur.ratio, ratioIn(prev).ratio, ratioIn(yoy).ratio), count: rCur.count },
    },
    monthly: { months, sales: sumByMonth(saleItems, months), orders: sumByMonth(orderItems, months) },
    customers: salesByCustomer(sales.filter((s) => inPeriod(s.salesDate, period))).map((c) => ({ name: names.get(c.customerId) ?? "", supply: c.supply, share: c.share })),
    profit: profitRanks(profitRows, 5),
    utilization: utilCur.rows,
    changes: {
      months: changeMonths,
      rows: countByMonthType(
        (changesRes.data ?? []).map((c) => ({ date: c.requested_on as string, type: c.type as ChangeType })),
        changeMonths,
        CHANGE_TYPES,
      ),
    },
    warnings: {
      overCost: costs
        .filter((c) => c.ratio != null && c.ratio >= 1)
        .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))
        .map((c) => ({ moldId: c.moldId, moldNo: c.moldNo, ratio: c.ratio! })),
      overdue: receivables
        .filter((r) => r.oldestDays > 60)
        .map((r) => ({ customer: names.get(r.customerId) ?? "", amount: r.buckets.d90 + r.buckets.over90, days: r.oldestDays }))
        .filter((r) => r.amount > 0),
      unbilled: { amount: unbilled.unbilled, count: unbilled.unbilledCount },
    },
  };
}
