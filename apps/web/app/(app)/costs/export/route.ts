import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { readCostFilters } from "@/lib/cost-filters";
import { listCosts } from "@/lib/data/costs";
import { toCsv } from "@/lib/filters";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

/** S70 [엑셀 내려받기] — 지금 보고 있는 조건 그대로 CSV */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const today = kstToday();
  const rows = await listCosts(m.company_id, readCostFilters(Object.fromEntries(request.nextUrl.searchParams.entries())), today);
  const ratio = (r: number | null) => (r == null ? "" : Math.round(r * 1000) / 10);
  const csv = toCsv(
    [
      t("costs.mold"),
      t("costs.moldName"),
      t("costs.customer"),
      t("costs.status"),
      t("costs.contract"),
      t("costs.cat.material"),
      t("costs.cat.outsourcing"),
      t("costs.cat.internal"),
      t("costs.cat.other"),
      t("costs.total"),
      t("costs.planned"),
      t("costs.forecast"),
      t("costs.profit"),
      `${t("costs.ratio")}(%)`,
      `${t("costs.vsPlan")}(%)`,
    ],
    rows.map((r) => [
      r.moldNo,
      r.moldName,
      r.customer,
      t(`enums.moldStatus.${r.status}`),
      r.contract,
      r.material,
      r.outsourcing,
      r.internal,
      r.other,
      r.total,
      r.planned,
      r.forecast,
      r.profit,
      ratio(r.ratio),
      ratio(r.planRatio),
    ]),
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="costs-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`금형원가-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
