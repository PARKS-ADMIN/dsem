import Link from "next/link";
import { ChangeStatusBadge, ChangeTypeBadge } from "@/components/changes/change-status";
import type { ChangeRow } from "@/lib/data/changes";
import { hoursText, shortDate, won } from "@/lib/format";
import { t } from "@/lib/i18n";

/** S60 변경 목록 표 (금형 상세 '변경이력' 탭에서도 씀) */
export function ChangeTable({ rows, today, showMold = true, showMoney = true }: { rows: ChangeRow[]; today: string; showMold?: boolean; showMoney?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[1080px] text-[15px]" data-testid="change-table">
        <thead className="bg-slate-50 text-left text-sm text-slate-600">
          <tr>
            <th className="px-3 py-2 font-semibold">{t("changes.no")}</th>
            <th className="px-3 py-2 font-semibold">{t("changes.requestedOn")}</th>
            {showMold && <th className="px-3 py-2 font-semibold">{t("changes.mold")}</th>}
            <th className="px-3 py-2 font-semibold">{t("changes.type")}</th>
            <th className="px-3 py-2 font-semibold">{t("changes.titleField")}</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">{t("changes.estActual")}</th>
            {showMoney && <th className="px-3 py-2 text-right font-semibold">{t("changes.addedCost")}</th>}
            {showMoney && <th className="px-3 py-2 text-right font-semibold">{t("changes.billColumn")}</th>}
            <th className="px-3 py-2 font-semibold">{t("changes.status")}</th>
            <th className="px-3 py-2 font-semibold">{t("changes.assignee")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50" data-testid="change-row" data-change={r.change_no}>
              <td className="whitespace-nowrap px-3 py-2 font-semibold">
                <Link href={`/changes/${r.id}`} className="text-brand-700 hover:underline">
                  {r.change_no}
                </Link>
              </td>
              <td className="whitespace-nowrap px-3 py-2 num">{shortDate(r.requested_on, today)}</td>
              {showMold && (
                <td className="whitespace-nowrap px-3 py-2">
                  <Link href={`/molds/${r.moldId}?tab=changes`} className="hover:underline">
                    {r.moldNo}
                  </Link>
                </td>
              )}
              <td className="whitespace-nowrap px-3 py-2">
                <ChangeTypeBadge type={r.type} round={r.tryout_round} />
              </td>
              <td className="px-3 py-2">
                {r.title}
                {r.defectName && <span className="ml-1 text-sm text-slate-500">· {r.defectName}</span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right num" data-testid="change-actual">
                {r.est_minutes != null ? t("changes.hours", { n: hoursText(r.est_minutes) }) : "–"} / {r.actualMinutes > 0 ? t("changes.hours", { n: hoursText(r.actualMinutes) }) : "–"}
              </td>
              {showMoney && <td className="whitespace-nowrap px-3 py-2 text-right num">{r.actualCost > 0 ? won(r.actualCost) : "–"}</td>}
              {showMoney && (
                <td className="whitespace-nowrap px-3 py-2 text-right num" data-bill={r.billable ? (r.billed ? "billed" : "unbilled") : "no"}>
                  {r.billable ? (
                    <>
                      {r.bill_amount != null ? won(r.bill_amount) : "–"}{" "}
                      <span className={r.billed ? "text-ok" : "font-semibold text-bad"}>{r.billed ? t("changes.billedShort") : t("changes.unbilledShort")}</span>
                    </>
                  ) : (
                    <span className="text-slate-400">{t("changes.notBillable")}</span>
                  )}
                </td>
              )}
              <td className="whitespace-nowrap px-3 py-2">
                <ChangeStatusBadge status={r.status} />
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-sm">{r.assignee ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
