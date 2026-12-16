import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Printer } from "lucide-react";
import { AuditLink } from "@/components/audit-link";
import { ConfirmButton } from "@/components/confirm-button";
import { PoForm } from "@/components/procurement/po-form";
import { PoDueBadge, PoStatusBadge } from "@/components/procurement/po-status";
import { ReceiveForm } from "@/components/procurement/receive-form";
import { Alert, Button, Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { cancelPurchaseOrder, confirmPurchaseOrder } from "@/lib/actions/procurement";
import { canEdit, requireMember } from "@/lib/auth";
import { getMoldLinkOptions, getPoFormOptions, getPurchaseOrder } from "@/lib/data/procurement";
import { kstToday, shortDate, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("procurement.detailTitle") };
export const instant = false;

const fmtQty = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

/** S53 발주 상세 — 작성 중이면 수정, 확정 뒤에는 입고 처리 */
export default async function PurchaseOrderPage({ params, searchParams }: PageProps<"/procurement/[id]">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const { id } = await params;
  const sp = await searchParams;
  const po = await getPurchaseOrder(ctx.company.id, id);
  if (!po) notFound();
  const edit = canEdit(ctx.role);
  const today = kstToday();
  const anyReceived = po.items.some((i) => i.received_qty > 0);
  const done = typeof sp.done === "string" ? sp.done : null;
  const error = typeof sp.error === "string" ? sp.error : null;

  const header = (
    <>
      <p className="mb-2 text-sm">
        <Link href={po.type === "outsourcing" ? "/procurement?tab=outsourcing" : "/procurement"} className="text-brand-700 hover:underline">
          ← {t("procurement.title")}
        </Link>
        {po.mold_id && (
          <>
            {" · "}
            <Link href={`/molds/${po.mold_id}?tab=procurement`} className="text-brand-700 hover:underline">
              {t("procurement.mold")} {po.moldNo}
            </Link>
          </>
        )}
      </p>
      <PageHeader
        title={`${po.po_no} · ${po.supplier.name}`}
        description={t(`enums.poType.${po.type}`)}
        actions={
          <>
            <AuditLink table="purchase_orders" row={po.id} />
            {po.status !== "draft" && (
              <Link href={`/procurement/${po.id}/print`} className={buttonClass("secondary")} target="_blank">
                <Printer className="h-4 w-4" /> {t("procurement.printPo")}
              </Link>
            )}
          </>
        }
      />
      {done && (
        <div className="mb-4">
          <Alert tone="ok">{t(`procurement.done.${done === "confirmed" ? "confirmed" : done === "cancelled" ? "cancelled" : "saved"}`)}</Alert>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Alert tone="bad">{t(error === "cancel" ? "procurement.cancelFailed" : "procurement.confirmFailed")}</Alert>
        </div>
      )}
    </>
  );

  // 작성 중: 수정 화면
  if (po.status === "draft" && edit) {
    const [opts, links] = await Promise.all([
      getPoFormOptions(ctx.company.id),
      po.mold_id ? getMoldLinkOptions(ctx.company.id, po.mold_id) : Promise.resolve({ parts: [], tasks: [] }),
    ]);
    return (
      <>
        {header}
        <div className="mb-4">
          <Alert tone="info">{t("procurement.draftNote")}</Alert>
        </div>
        <PoForm
          cancelHref="/procurement"
          suppliers={opts.suppliers}
          molds={po.mold_id && !opts.molds.some((m) => m.id === po.mold_id) ? [{ id: po.mold_id, label: `${po.moldNo} ${po.moldName}` }, ...opts.molds] : opts.molds}
          links={links}
          initial={{
            id: po.id,
            type: po.type,
            supplier_id: po.supplier_id,
            mold_id: po.mold_id ?? "",
            order_date: po.order_date,
            due_date: po.due_date ?? "",
            memo: po.memo ?? "",
            items: po.items.map((i) => ({ part_id: i.part_id ?? "", task_id: i.task_id ?? "", description: i.description, spec: i.spec ?? "", qty: i.qty, unit_price: i.unit_price })),
          }}
        />
        <form action={cancelPurchaseOrder} className="mt-6 flex justify-end">
          <input type="hidden" name="id" value={po.id} />
          <ConfirmButton variant="danger" message={t("procurement.cancelConfirm", { no: po.po_no })}>
            {t("procurement.cancel")}
          </ConfirmButton>
        </form>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Box label={t("procurement.status")}>
          <PoStatusBadge status={po.status} />
        </Box>
        <Box label={t("procurement.orderDate")}>
          <span className="num">{po.order_date}</span>
        </Box>
        <Box label={t("procurement.dueDate")}>
          <span className="num">{po.due_date ?? "–"}</span> <PoDueBadge due={po.due_date} today={today} status={po.status} />
        </Box>
        <Box label={t("procurement.supply")}>
          <span className="num">{won(po.supply_amount)}</span>
        </Box>
        <Box label={t("procurement.total")}>
          <span className="num">{won(po.supply_amount + po.vat_amount)}</span>
          <span className="ml-1 text-xs font-normal text-slate-500">({t("procurement.vatIncluded")})</span>
        </Box>
      </div>

      <Card className="mb-4">
        <CardTitle>{t("procurement.items")}</CardTitle>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[880px] text-[15px]" data-testid="po-items">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="w-10 px-2 py-2 font-semibold">#</th>
                <th className="px-2 py-2 font-semibold">{po.type === "outsourcing" ? t("procurement.linkTask") : t("procurement.linkPart")}</th>
                <th className="px-2 py-2 font-semibold">{t("procurement.description")}</th>
                <th className="px-2 py-2 font-semibold">{t("procurement.spec")}</th>
                <th className="px-2 py-2 text-right font-semibold">{t("procurement.qty")}</th>
                <th className="px-2 py-2 text-right font-semibold">{t("procurement.unitPrice")}</th>
                <th className="px-2 py-2 text-right font-semibold">{t("procurement.amount")}</th>
                <th className="px-2 py-2 text-right font-semibold">{t("procurement.receivedQty")}</th>
                <th className="px-2 py-2 font-semibold">{t("procurement.receivedOn")}</th>
              </tr>
            </thead>
            <tbody>
              {po.items.map((i) => (
                <tr key={i.id} className="border-t border-slate-100" data-testid="po-item">
                  <td className="px-2 py-2 text-slate-500 num">{i.sort}</td>
                  <td className="px-2 py-2 text-sm text-slate-600">{i.linkLabel ?? "–"}</td>
                  <td className="px-2 py-2 font-semibold">{i.description}</td>
                  <td className="px-2 py-2 text-sm">{i.spec ?? ""}</td>
                  <td className="px-2 py-2 text-right num">{fmtQty(i.qty)}</td>
                  <td className="px-2 py-2 text-right num">{won(i.unit_price)}</td>
                  <td className="px-2 py-2 text-right num">{won(i.amount)}</td>
                  <td className={`px-2 py-2 text-right num ${i.received_qty >= i.qty ? "font-semibold text-ok" : ""}`}>
                    {fmtQty(i.received_qty)} / {fmtQty(i.qty)}
                  </td>
                  <td className="px-2 py-2 num">{i.received_on ? shortDate(i.received_on, today) : "–"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
              <tr>
                <td colSpan={6} className="px-3 py-2 text-right">
                  {t("procurement.supply")} / {t("procurement.vat")}
                </td>
                <td className="px-2 py-2 text-right font-semibold num">{won(po.supply_amount)}</td>
                <td colSpan={2} className="px-2 py-2 num">
                  + {won(po.vat_amount)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {po.memo && <p className="mt-3 whitespace-pre-wrap text-[15px] text-slate-700">{po.memo}</p>}
      </Card>

      {edit && po.status === "draft" && (
        <form action={confirmPurchaseOrder}>
          <input type="hidden" name="id" value={po.id} />
          <Button type="submit">{t("procurement.confirm")}</Button>
        </form>
      )}

      {edit && (po.status === "ordered" || po.status === "partial") && (
        <Card className="mb-4">
          <CardTitle>{t("procurement.receiveTitle")}</CardTitle>
          <ReceiveForm poId={po.id} today={today} items={po.items} />
        </Card>
      )}

      {edit && !anyReceived && (po.status === "ordered" || po.status === "draft") && (
        <form action={cancelPurchaseOrder} className="mt-6 flex justify-end">
          <input type="hidden" name="id" value={po.id} />
          <ConfirmButton variant="danger" message={t("procurement.cancelConfirm", { no: po.po_no })}>
            {t("procurement.cancel")}
          </ConfirmButton>
        </form>
      )}
    </>
  );
}

function Box({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 text-[17px] font-semibold">{children}</div>
    </div>
  );
}
