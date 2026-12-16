import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { listPurchaseOrders } from "@/lib/data/procurement";
import { toCsv } from "@/lib/filters";
import { t } from "@/lib/i18n";
import { readPoFilters } from "@/lib/procurement-filters";

/** S52 [엑셀 내려받기] — 지금 보고 있는 조건 그대로 CSV */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const rows = await listPurchaseOrders(m.company_id, readPoFilters(Object.fromEntries(request.nextUrl.searchParams.entries())));
  const csv = toCsv(
    [t("procurement.poNo"), t("procurement.type"), t("procurement.supplier"), t("procurement.mold"), t("procurement.itemCount"), t("procurement.supply"), t("procurement.vat"), t("procurement.orderDate"), t("procurement.dueDate"), t("procurement.status")],
    rows.map((r) => [r.po_no, t(`enums.poType.${r.type}`), r.supplier, r.moldNo, r.itemCount, r.supply_amount, r.vat_amount, r.order_date, r.due_date, t(`enums.poStatus.${r.status}`)]),
  );
  const today = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="purchase-orders-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`발주목록-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
