import Link from "next/link";
import { PoDueBadge, PoStatusBadge } from "@/components/procurement/po-status";
import { shortDate, won } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { PoRow } from "@/lib/data/procurement";

/** 발주 표 (S52 목록·금형 조달 탭 공용) */
export function PoTable({ rows, today, showMold = true }: { rows: PoRow[]; today: string; showMold?: boolean }) {
  const supply = rows.filter((r) => r.status !== "cancelled").reduce((s, r) => s + r.supply_amount, 0);
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table className="w-full min-w-[920px] text-[15px]" data-testid="po-table">
        <thead className="bg-slate-50 text-left text-sm text-slate-600">
          <tr>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.poNo")}</th>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.type")}</th>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.supplier")}</th>
            {showMold && <th className="px-3 py-2.5 font-semibold">{t("procurement.mold")}</th>}
            <th className="px-3 py-2.5 text-right font-semibold">{t("procurement.itemCount")}</th>
            <th className="px-3 py-2.5 text-right font-semibold">{t("procurement.supply")}</th>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.orderDate")}</th>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.dueDate")}</th>
            <th className="px-3 py-2.5 font-semibold">{t("procurement.status")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-100 hover:bg-brand-50/50" data-testid="po-row" data-po={r.po_no}>
              <td className="px-3 py-2.5 font-mono text-sm">
                <Link href={`/procurement/${r.id}`} className="font-semibold text-brand-700 hover:underline">
                  {r.po_no}
                </Link>
              </td>
              <td className="px-3 py-2.5 text-sm">{t(`enums.poType.${r.type}`)}</td>
              <td className="px-3 py-2.5">{r.supplier}</td>
              {showMold && (
                <td className="px-3 py-2.5 font-mono text-sm">
                  {r.moldId ? (
                    <Link href={`/molds/${r.moldId}?tab=procurement`} className="hover:underline">
                      {r.moldNo}
                    </Link>
                  ) : (
                    "–"
                  )}
                </td>
              )}
              <td className="px-3 py-2.5 text-right num">{r.itemCount}</td>
              <td className="px-3 py-2.5 text-right num">{won(r.supply_amount)}</td>
              <td className="px-3 py-2.5 num">{shortDate(r.order_date, today)}</td>
              <td className="px-3 py-2.5 num">
                {r.due_date ? shortDate(r.due_date, today) : "–"} <PoDueBadge due={r.due_date} today={today} status={r.status} />
              </td>
              <td className="px-3 py-2.5">
                <PoStatusBadge status={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
          <tr>
            <td colSpan={showMold ? 5 : 4} className="px-3 py-2.5 font-semibold">
              {t("common.total")} · {t("common.count", { n: rows.length })}
            </td>
            <td className="px-3 py-2.5 text-right font-semibold num">{won(supply)}</td>
            <td colSpan={3} className="px-3 py-2.5 text-xs text-slate-500">
              {t("procurement.totalNote")}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
