import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { OrderStatusBadge, ProgressBar } from "@/components/status";
import { Alert, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { getPartners } from "@/lib/data/partners";
import { listOrders } from "@/lib/data/orders";
import { readOrderFilters } from "@/lib/filters";
import { shortDate, won } from "@/lib/format";
import { t } from "@/lib/i18n";
import { ORDER_STATUSES } from "@/lib/types";

export const metadata: Metadata = { title: t("orders.title") };
export const instant = false;

/** S20 수주 목록 */
export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const sp = await searchParams;
  const f = readOrderFilters(sp);
  const [orders, customers] = await Promise.all([listOrders(ctx.company.id, f), getPartners(ctx.company.id, { customersOnly: true })]);
  const total = orders.reduce((s, o) => s + o.amount, 0);
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const filtered = Boolean(f.customer || f.q || f.from || f.to || f.status !== "in_progress");

  return (
    <>
      <PageHeader
        title={t("orders.title")}
        description={t("orders.description")}
        actions={
          <>
            <a href={`/orders/export?${query}`} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
            {canEdit(ctx.role) && (
              <Link href="/orders/new" className={buttonClass("primary")}>
                {t("orders.new")}
              </Link>
            )}
          </>
        }
      />

      <form className="mb-4 grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-[150px_200px_1fr_150px_150px_auto]" method="get">
        <Select name="status" defaultValue={f.status} aria-label={t("orders.filterStatus")}>
          <option value="all">{t("common.all")}</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`enums.orderStatus.${s}`)}
            </option>
          ))}
        </Select>
        <Select name="customer" defaultValue={f.customer ?? ""} aria-label={t("orders.filterCustomer")}>
          <option value="">{t("orders.filterCustomer")}: {t("common.all")}</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Input name="q" defaultValue={f.q ?? ""} placeholder={t("orders.filterText")} aria-label={t("orders.filterText")} />
        <Input name="from" type="date" defaultValue={f.from ?? ""} aria-label={t("orders.filterFrom")} title={t("orders.filterFrom")} />
        <Input name="to" type="date" defaultValue={f.to ?? ""} aria-label={t("orders.filterTo")} title={t("orders.filterTo")} />
        <div className="flex gap-2">
          <button type="submit" className={buttonClass("primary")}>
            {t("common.filter")}
          </button>
          {filtered && (
            <Link href="/orders" className={buttonClass("ghost")}>
              {t("common.reset")}
            </Link>
          )}
        </div>
      </form>

      {orders.length === 0 ? (
        <Alert tone="info">{filtered ? t("orders.empty") : t("orders.emptyFirst")}</Alert>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[1000px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">{t("orders.orderNo")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.customer")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.project")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.partNo")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.partName")}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{t("orders.moldCount")}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{t("orders.amount")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.dueDate")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.progress")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("orders.status")}</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-slate-100 hover:bg-brand-50/50">
                  <td className="px-3 py-2.5 font-mono text-sm">
                    <Link href={`/orders/${o.id}`} className="font-semibold text-brand-700 hover:underline">
                      {o.order_no}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">{o.customer?.name ?? "–"}</td>
                  <td className="px-3 py-2.5">{o.project_name ?? "–"}</td>
                  <td className="px-3 py-2.5 font-mono text-sm">{o.part_no ?? "–"}</td>
                  <td className="px-3 py-2.5">
                    <Link href={`/orders/${o.id}`} className="hover:underline">
                      {o.part_name}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-right num">{o.moldCount}</td>
                  <td className="px-3 py-2.5 text-right num">{won(o.amount)}</td>
                  <td className="px-3 py-2.5 num">{shortDate(o.due_date)}</td>
                  <td className="px-3 py-2.5">
                    <ProgressBar value={o.progress} />
                  </td>
                  <td className="px-3 py-2.5">
                    <OrderStatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
              <tr>
                <td colSpan={5} className="px-3 py-2.5 font-semibold">
                  {t("common.total")} · {t("common.count", { n: orders.length })}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold num">{orders.reduce((s, o) => s + o.moldCount, 0)}</td>
                <td className="px-3 py-2.5 text-right font-semibold num">{won(total)}</td>
                <td colSpan={3} className="px-3 py-2.5 text-xs text-slate-500">
                  {t("orders.salesSoon")}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
