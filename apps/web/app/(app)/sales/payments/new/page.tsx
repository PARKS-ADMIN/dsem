import { daysBetween } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { PaymentForm } from "@/components/sales/payment-form";
import { Alert, Card, PageHeader, Select, buttonClass } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getPartners } from "@/lib/data/partners";
import { listSales } from "@/lib/data/sales";
import { kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("sales.newPaymentTitle") };
export const instant = false;

/** S25 수금 등록 — 고객사를 고르면 그 고객사의 미수 매출이 오래된 순으로 나온다 */
export default async function NewPaymentPage({ searchParams }: PageProps<"/sales/payments/new">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const today = kstToday();
  const [customers, sales] = await Promise.all([getPartners(ctx.company.id, { customersOnly: true }), listSales(ctx.company.id)]);
  const openByCustomer = new Map<string, number>();
  for (const s of sales) if (s.outstanding > 0) openByCustomer.set(s.customerId, (openByCustomer.get(s.customerId) ?? 0) + s.outstanding);
  const customer = typeof sp.customer === "string" ? customers.find((c) => c.id === sp.customer) : undefined;
  const order = typeof sp.order === "string" && /^[0-9a-f-]{36}$/i.test(sp.order) ? sp.order : "";
  const back = order ? `/orders/${order}` : "/sales?tab=receivables";
  const open = customer
    ? sales
        .filter((s) => s.customerId === customer.id && s.outstanding > 0)
        .sort((a, b) => a.salesDate.localeCompare(b.salesDate))
        .map((s) => ({
          id: s.id,
          salesDate: s.salesDate,
          orderNo: s.orderNo,
          partName: s.partName,
          moldNo: s.moldNo,
          total: s.supply + s.vat,
          outstanding: s.outstanding,
          days: Math.max(0, daysBetween(s.salesDate, today)),
        }))
    : [];
  // 미수가 있는 고객사를 위로
  const sorted = [...customers].sort((a, b) => (openByCustomer.get(b.id) ?? 0) - (openByCustomer.get(a.id) ?? 0) || a.name.localeCompare(b.name, "ko"));

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={back} className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader title={t("sales.newPaymentTitle")} description={t("sales.newPaymentHelp")} />
      <Card className="mb-5">
        <form method="get" className="flex flex-wrap items-end gap-2">
          {order && <input type="hidden" name="order" value={order} />}
          <label className="block min-w-72 flex-1 space-y-1.5">
            <span className="block text-sm font-semibold text-slate-700">{t("orders.customer")}</span>
            <Select name="customer" defaultValue={customer?.id ?? ""} aria-label={t("orders.customer")}>
              <option value="">{t("orders.selectCustomer")}</option>
              {sorted.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {openByCustomer.get(c.id) ? ` · ${t("sales.outstanding")} ${won(openByCustomer.get(c.id))}원` : ""}
                </option>
              ))}
            </Select>
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            {t("sales.showOpen")}
          </button>
        </form>
      </Card>
      {!customer ? (
        <Alert tone="info">{t("sales.pickCustomerFirst")}</Alert>
      ) : (
        <PaymentForm key={customer.id} customerId={customer.id} sales={open} today={today} back={back} />
      )}
    </>
  );
}
