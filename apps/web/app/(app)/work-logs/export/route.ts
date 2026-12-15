import type { NextRequest } from "next/server";
import { getContext } from "@/lib/auth";
import { getWorkLogs } from "@/lib/data/worklogs";
import { toCsv } from "@/lib/filters";
import { hoursText, kstToday, kstTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

/** S43 [엑셀 내려받기] — 그날 작업일보 CSV (엑셀에서 열림) */
export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || m.role === "worker") return new Response(t("common.noPermission"), { status: 403 });
  const d = request.nextUrl.searchParams.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : kstToday();
  const supabase = await createClient();
  const { data: company } = await supabase.from("companies").select("work_end").eq("id", m.company_id).single();
  const rows = await getWorkLogs(m.company_id, { from: date, to: date }, (company?.work_end ?? "17:30").slice(0, 5));
  const csv = toCsv(
    [
      t("dispatch.worker"), t("molds.moldNo"), t("molds.tasks.part"), t("templates.process"), t("molds.tasks.equipment"),
      t("shop.finish.startAt"), t("shop.finish.endAt"), t("workLogs.hours"), t("shop.finish.result"), t("shop.finish.defectType"),
      t("shop.finish.inspection"), t("shop.finish.memo"), t("workLogs.photos"), t("workLogs.source"), t("workLogs.approval"), t("workLogs.anomalyCol"),
    ],
    rows.map((r) => [
      r.workerName, r.moldNo, r.partName, r.processName, r.equipmentName,
      kstTime(r.startedAt, date), r.endedAt ? kstTime(r.endedAt, date) : "", r.workMinutes === null ? "" : hoursText(r.workMinutes),
      r.result ? t(`shop.finish.results.${r.result}`) : "", r.defectName, r.inspectionValues.join(" / "), r.note, r.photoCount,
      t(`workLogs.sources.${r.source}`), r.approvedAt ? t("workLogs.approvedBadge") : "", r.anomalies.map((a) => t(`workLogs.anomaly.${a}`)).join(" / "),
    ]),
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="work-logs-${date}.csv"; filename*=UTF-8''${encodeURIComponent(`작업일보-${date}.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
