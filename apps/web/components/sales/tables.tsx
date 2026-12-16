import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { CancelSaleButton } from "@/components/sales/sale-actions";
import { cx } from "@/components/ui";
import { deletePayment } from "@/lib/actions/sales";
import type { PaymentRow, SaleRow } from "@/lib/data/sales";
import { won } from "@/lib/format";
import { t } from "@/lib/i18n";

/** 매출 내역 표 — /sales 내역 탭과 수주 상세가 함께 쓴다 */
export function SalesTable({ rows, edit, hideOrder }: { rows: SaleRow[]; edit: boolean; hideOrder?: boolean }) {
  if (rows.length === 0) return <p className="text-slate-500">{t("sales.noSales")}</p>;
  const live = rows.filter((r) => r.status === "normal");
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-[15px]" data-testid="sales-table">
        <thead className="bg-slate-50 text-sm text-slate-600">
          <tr>
            <th className="px-2 py-2 text-left font-semibold">{t("sales.salesDate")}</th>
            {!hideOrder && <th className="px-2 py-2 text-left font-semibold">{t("sales.order")}</th>}
            <th className="px-2 py-2 text-left font-semibold">{t("sales.mold")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.supply")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.vat")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.received")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.outstanding")}</th>
            <th className="px-2 py-2 text-left font-semibold">{t("sales.memo")}</th>
            <th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cx("border-t border-slate-100", r.status === "cancelled" && "text-slate-400 line-through")} data-testid="sale-row" data-status={r.status}>
              <td className="px-2 py-2 num">{r.salesDate}</td>
              {!hideOrder && (
                <td className="px-2 py-2">
                  <Link href={`/orders/${r.orderId}`} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                    {r.orderNo}
                  </Link>
                  <span className="ml-2 text-sm">{r.customerName}</span>
                </td>
              )}
              <td className="px-2 py-2 font-mono text-sm">{r.moldNo ?? "–"}</td>
              <td className="px-2 py-2 text-right num">{won(r.supply)}</td>
              <td className="px-2 py-2 text-right num">{won(r.vat)}</td>
              <td className="px-2 py-2 text-right num">{won(r.allocated)}</td>
              <td className={cx("px-2 py-2 text-right font-semibold num", r.outstanding > 0 && "text-amber-700")} data-testid="sale-outstanding">
                {won(r.outstanding)}
              </td>
              <td className="max-w-56 truncate px-2 py-2 text-sm">{r.status === "cancelled" ? t("sales.status.cancelled") : (r.memo ?? "")}</td>
              <td className="px-2 py-2 text-right no-underline">{edit && r.status === "normal" && <CancelSaleButton id={r.id} />}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr>
            <td className="px-2 py-2" colSpan={hideOrder ? 2 : 3}>
              {t("common.total")}
            </td>
            <td className="px-2 py-2 text-right num">{won(live.reduce((s, r) => s + r.supply, 0))}</td>
            <td className="px-2 py-2 text-right num">{won(live.reduce((s, r) => s + r.vat, 0))}</td>
            <td className="px-2 py-2 text-right num">{won(live.reduce((s, r) => s + r.allocated, 0))}</td>
            <td className="px-2 py-2 text-right num">{won(live.reduce((s, r) => s + r.outstanding, 0))}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function PaymentsTable({ rows, edit }: { rows: PaymentRow[]; edit: boolean }) {
  if (rows.length === 0) return <p className="text-slate-500">{t("sales.noPayments")}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-[15px]" data-testid="payments-table">
        <thead className="bg-slate-50 text-sm text-slate-600">
          <tr>
            <th className="px-2 py-2 text-left font-semibold">{t("sales.paidOn")}</th>
            <th className="px-2 py-2 text-left font-semibold">{t("orders.customer")}</th>
            <th className="px-2 py-2 text-left font-semibold">{t("sales.method")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.payAmount")}</th>
            <th className="px-2 py-2 text-left font-semibold">{t("sales.allocTo")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("sales.unallocatedCol")}</th>
            <th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-t border-slate-100" data-testid="payment-row">
              <td className="px-2 py-2 num">{p.paidOn}</td>
              <td className="px-2 py-2">{p.customerName}</td>
              <td className="px-2 py-2">{t(`sales.methods.${p.method}`)}</td>
              <td className="px-2 py-2 text-right font-semibold num">{won(p.amount)}</td>
              <td className="px-2 py-2 text-sm">
                {p.allocations.map((a) => (
                  <span key={a.salesId} className="mr-2 inline-block">
                    <span className="font-mono">{a.orderNo}</span> ({a.salesDate}) <span className="num">{won(a.amount)}</span>
                  </span>
                ))}
              </td>
              <td className={cx("px-2 py-2 text-right num", p.amount - p.allocated > 0 && "text-amber-700")}>{won(p.amount - p.allocated)}</td>
              <td className="px-2 py-2 text-right">
                {edit && (
                  <form action={deletePayment}>
                    <input type="hidden" name="id" value={p.id} />
                    <ConfirmButton variant="ghost" className="min-h-8 px-2 text-sm text-bad" message={t("sales.confirmDeletePayment")}>
                      {t("common.delete")}
                    </ConfirmButton>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
