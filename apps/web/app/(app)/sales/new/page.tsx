import type { Metadata } from "next";
import Link from "next/link";
import { SaleForm } from "@/components/sales/sale-form";
import { Alert, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getSaleFormOptions, getSalesByOrder } from "@/lib/data/sales";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("sales.newSaleTitle") };
export const instant = false;

/** S24 매출 등록 — 수주 상세에서 오면 그 수주가 미리 골라져 있다 */
export default async function NewSalePage({ searchParams }: PageProps<"/sales/new">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const [orders, byOrder] = await Promise.all([getSaleFormOptions(ctx.company.id), getSalesByOrder(ctx.company.id)]);
  const pre = typeof sp.order === "string" && orders.some((o) => o.id === sp.order) ? sp.order : "";
  const back = pre ? `/orders/${pre}` : "/sales?tab=ledger";
  const sold = Object.fromEntries([...byOrder.entries()].map(([k, v]) => [k, v.supply]));
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={back} className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader title={t("sales.newSaleTitle")} description={t("sales.newSaleHelp")} />
      {orders.length === 0 ? <Alert tone="info">{t("sales.noOrders")}</Alert> : <SaleForm orders={orders} defaultOrder={pre} today={kstToday()} back={back} soldByOrder={sold} />}
    </>
  );
}
