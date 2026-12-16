import type { NextRequest } from "next/server";
import { canEdit, getContext } from "@/lib/auth";
import { readChangeFilters } from "@/lib/changes-filters";
import { listChanges } from "@/lib/data/changes";
import { toCsv } from "@/lib/filters";
import { t } from "@/lib/i18n";

/** S60 [엑셀 내려받기] — 지금 보고 있는 조건 그대로 CSV */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || !(canEdit(m.role) || m.role === "executive")) {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const rows = await listChanges(m.company_id, readChangeFilters(Object.fromEntries(request.nextUrl.searchParams.entries())));
  const csv = toCsv(
    [
      t("changes.no"),
      t("changes.requestedOn"),
      t("changes.mold"),
      t("changes.type"),
      t("changes.tryoutRound"),
      t("changes.titleField"),
      t("changes.defectType"),
      t("changes.estMinutes"),
      t("changes.actualMinutes"),
      t("changes.addedCost"),
      t("changes.billable"),
      t("changes.billAmount"),
      t("changes.billed"),
      t("changes.status"),
      t("changes.assignee"),
    ],
    rows.map((r) => [
      r.change_no,
      r.requested_on,
      r.moldNo,
      t(`enums.changeType.${r.type}`),
      r.tryout_round,
      r.title,
      r.defectName,
      r.est_minutes,
      r.actualMinutes,
      r.actualCost,
      r.billable ? t("common.yes") : t("common.no"),
      r.bill_amount,
      r.billed ? t("common.yes") : t("common.no"),
      t(`enums.changeStatus.${r.status}`),
      r.assignee,
    ]),
  );
  const today = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="changes-${today}.csv"; filename*=UTF-8''${encodeURIComponent(`변경이력-${today}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
