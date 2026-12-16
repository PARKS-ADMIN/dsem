import { AGING_BUCKETS, receivablesByCustomer, salesByOrder } from "@mes/core";
import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { getBacklog, listSales } from "@/lib/data/sales";
import { toCsv } from "@/lib/filters";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { readSalesFilters } from "@/lib/sales-filters";

/** S23 [엑셀 내려받기] — 미수금 탭은 고객사별 미수, 수주잔고 탭은 잔고, 그 밖은 매출 내역 */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const f = readSalesFilters(Object.fromEntries(request.nextUrl.searchParams.entries()));
  const today = kstToday();
  const all = await listSales(m.company_id);
  let csv: string;
  let name: string;
  if (f.tab === "receivables") {
    const names = new Map(all.map((s) => [s.customerId, s.customerName]));
    csv = toCsv(
      [t("orders.customer"), t("sales.balance"), t("sales.oldest"), ...AGING_BUCKETS.map((b) => t(`sales.aging.${b}`))],
      receivablesByCustomer(all, today).map((r) => [names.get(r.customerId), r.balance, r.oldestDays, ...AGING_BUCKETS.map((b) => r.buckets[b])]),
    );
    name = "미수금";
  } else if (f.tab === "backlog") {
    const rows = await getBacklog(m.company_id, salesByOrder(all));
    csv = toCsv(
      [t("orders.orderNo"), t("orders.customer"), t("orders.partName"), t("orders.dueDate"), t("orders.amount"), t("orders.sales"), t("sales.backlog")],
      rows.map((r) => [r.orderNo, r.customerName, r.partName, r.dueDate, r.amount, r.supply, r.backlog]),
    );
    name = "수주잔고";
  } else {
    const rows = all.filter((s) => (!f.customer || s.customerId === f.customer) && (!f.from || s.salesDate >= f.from) && (!f.to || s.salesDate <= f.to));
    csv = toCsv(
      [t("sales.salesDate"), t("orders.orderNo"), t("orders.customer"), t("orders.partName"), t("sales.mold"), t("sales.supply"), t("sales.vat"), t("sales.received"), t("sales.outstanding"), t("sales.statusLabel"), t("sales.memo")],
      rows.map((s) => [s.salesDate, s.orderNo, s.customerName, s.partName, s.moldNo, s.supply, s.vat, s.allocated, s.outstanding, t(`sales.status.${s.status}`), s.memo]),
    );
    name = "매출내역";
  }
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sales-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`${name}-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
