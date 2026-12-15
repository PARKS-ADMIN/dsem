import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { listOrders } from "@/lib/data/orders";
import { readOrderFilters, toCsv } from "@/lib/filters";
import { t } from "@/lib/i18n";

/** S20 [엑셀 내려받기] — 지금 보고 있는 조건 그대로 CSV */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const orders = await listOrders(m.company_id, readOrderFilters(sp));
  const csv = toCsv(
    [t("orders.orderNo"), t("orders.customer"), t("orders.orderDate"), t("orders.project"), t("orders.partNo"), t("orders.partName"), t("orders.moldCount"), t("orders.amount"), t("orders.dueDate"), t("orders.progress"), t("orders.status")],
    orders.map((o) => [o.order_no, o.customer?.name, o.order_date, o.project_name, o.part_no, o.part_name, o.moldCount, o.amount, o.due_date, o.progress, t(`enums.orderStatus.${o.status}`)]),
  );
  const today = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="orders-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`수주목록-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
