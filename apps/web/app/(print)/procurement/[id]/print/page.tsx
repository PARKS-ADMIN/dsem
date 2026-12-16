import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintToolbar } from "@/components/print-toolbar";
import { requireMember } from "@/lib/auth";
import { getPurchaseOrder } from "@/lib/data/procurement";
import { won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("procurement.sheetTitle") };
export const instant = false;

const fmtQty = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

/** 발주서 (A4) — 회사명, 거래처, 품목, 금액, 납기. 인쇄 창에서 'PDF로 저장' */
export default async function PurchaseOrderPrintPage({ params }: PageProps<"/procurement/[id]/print">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const { id } = await params;
  const po = await getPurchaseOrder(ctx.company.id, id);
  if (!po) notFound();
  const rows = Math.max(0, 12 - po.items.length);

  return (
    <>
      <PrintToolbar title={`${t("procurement.sheetTitle")} — ${po.po_no}`} />
      <section className="a4-page" data-testid="po-sheet">
        <h2 className="mb-1 text-center text-3xl font-extrabold tracking-[0.5em]">{t("procurement.sheetTitle")}</h2>
        {po.status === "cancelled" && <p className="mb-2 text-center text-lg font-bold text-red-700">{t("enums.poStatus.cancelled")}</p>}
        <div className="mb-4 mt-4 grid grid-cols-2 gap-4 text-[13px]">
          <table className="print-table">
            <tbody>
              <tr>
                <th className="w-24">{t("procurement.sheetTo")}</th>
                <td className="text-base font-bold">{po.supplier.name} {t("procurement.sheetHonor")}</td>
              </tr>
              <tr>
                <th>{t("procurement.sheetContact")}</th>
                <td>{[po.supplier.contact_name, po.supplier.phone, po.supplier.email].filter(Boolean).join(" · ") || " "}</td>
              </tr>
              <tr>
                <th>{t("procurement.poNo")}</th>
                <td className="font-mono">{po.po_no}</td>
              </tr>
              <tr>
                <th>{t("procurement.orderDate")}</th>
                <td>{po.order_date}</td>
              </tr>
              <tr>
                <th>{t("procurement.dueDate")}</th>
                <td className="font-bold">{po.due_date ?? "–"}</td>
              </tr>
            </tbody>
          </table>
          <table className="print-table">
            <tbody>
              <tr>
                <th className="w-24">{t("procurement.sheetFrom")}</th>
                <td className="text-base font-bold">{ctx.company.name}</td>
              </tr>
              <tr>
                <th>{t("procurement.sheetBizNo")}</th>
                <td>{ctx.company.biz_no ?? " "}</td>
              </tr>
              <tr>
                <th>{t("procurement.mold")}</th>
                <td>{po.moldNo ? `${po.moldNo} ${po.moldName ?? ""}` : "–"}</td>
              </tr>
              <tr>
                <th>{t("procurement.type")}</th>
                <td>{t(`enums.poType.${po.type}`)}</td>
              </tr>
              <tr>
                <th>{t("procurement.total")}</th>
                <td className="font-bold">
                  {won(po.supply_amount + po.vat_amount)} {t("procurement.won")} ({t("procurement.vatIncluded")})
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <table className="print-table">
          <thead>
            <tr>
              <th className="w-8">#</th>
              <th>{t("procurement.description")}</th>
              <th>{t("procurement.spec")}</th>
              <th className="w-16">{t("procurement.qty")}</th>
              <th className="w-24">{t("procurement.unitPrice")}</th>
              <th className="w-28">{t("procurement.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {po.items.map((i) => (
              <tr key={i.id}>
                <td className="text-center">{i.sort}</td>
                <td>{i.description}</td>
                <td>{i.spec ?? ""}</td>
                <td className="text-right">{fmtQty(i.qty)}</td>
                <td className="text-right">{won(i.unit_price)}</td>
                <td className="text-right">{won(i.amount)}</td>
              </tr>
            ))}
            {Array.from({ length: rows }, (_, k) => (
              <tr key={`e${k}`}>
                <td>&nbsp;</td>
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={5} className="text-right">
                {t("procurement.supply")}
              </th>
              <td className="text-right font-bold">{won(po.supply_amount)}</td>
            </tr>
            <tr>
              <th colSpan={5} className="text-right">
                {t("procurement.vat")}
              </th>
              <td className="text-right">{won(po.vat_amount)}</td>
            </tr>
            <tr>
              <th colSpan={5} className="text-right">
                {t("procurement.total")}
              </th>
              <td className="text-right font-bold">{won(po.supply_amount + po.vat_amount)}</td>
            </tr>
          </tfoot>
        </table>
        {po.memo && (
          <p className="mt-3 whitespace-pre-wrap text-[13px]">
            <b>{t("procurement.memo")}:</b> {po.memo}
          </p>
        )}
        <p className="mt-6 text-center text-[13px]">{t("procurement.sheetFooter")}</p>
      </section>
    </>
  );
}
