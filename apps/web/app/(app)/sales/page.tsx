import { AGING_BUCKETS, monthlySales, monthsBack, receivablesByCustomer, salesByCustomer, salesByOrder } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PaymentsTable, SalesTable } from "@/components/sales/tables";
import { Alert, Card, PageHeader, Select, Input, buttonClass, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { getPartners } from "@/lib/data/partners";
import { getBacklog, listPayments, listSales, type SaleRow } from "@/lib/data/sales";
import { kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";
import { SALES_TABS, readSalesFilters, salesQuery, type SalesTab } from "@/lib/sales-filters";

export const metadata: Metadata = { title: t("sales.title") };
export const instant = false;

const BAR = "#257de0";

/** S23 매출·수금 현황 — 월별 / 고객사별 / 미수금 / 수주잔고 / 매출·수금 내역 */
export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readSalesFilters(await searchParams);
  const today = kstToday();
  const edit = canEdit(ctx.role);
  const [all, customers] = await Promise.all([listSales(ctx.company.id), getPartners(ctx.company.id, { customersOnly: true })]);
  const names = new Map(customers.map((c) => [c.id, c.name]));
  for (const s of all) if (!names.has(s.customerId)) names.set(s.customerId, s.customerName);

  const byOrder = salesByOrder(all);
  const receivables = receivablesByCustomer(all, today);
  const totalOpen = receivables.reduce((s, r) => s + r.balance, 0);
  const months = monthsBack(today, 12);
  const monthly = monthlySales(all, months);
  const thisYear = all.filter((s) => s.salesDate.startsWith(today.slice(0, 4)));
  const backlog = await getBacklog(ctx.company.id, byOrder);
  const ledger = f.tab === "ledger" ? all.filter((s) => (!f.customer || s.customerId === f.customer) && (!f.from || s.salesDate >= f.from) && (!f.to || s.salesDate <= f.to)) : [];
  const payments = f.tab === "ledger" ? await listPayments(ctx.company.id, { customer: f.customer, from: f.from, to: f.to }) : [];

  return (
    <>
      <PageHeader
        title={t("sales.title")}
        description={t("sales.description")}
        actions={
          <>
            <a href={`/sales/export${salesQuery(f)}`} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
            {edit && (
              <>
                <Link href="/sales/payments/new" className={buttonClass("secondary")}>
                  {t("sales.newPayment")}
                </Link>
                <Link href="/sales/new" className={buttonClass("primary")}>
                  {t("sales.newSale")}
                </Link>
              </>
            )}
          </>
        }
      />
      {f.paid && (
        <div className="mb-4">
          <Alert tone="ok">{t("sales.paymentSaved")}</Alert>
        </div>
      )}
      {f.sale && (
        <div className="mb-4">
          <Alert tone="ok">{t("sales.saleSaved")}</Alert>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("sales.kpiThisMonth")} value={won(monthly[monthly.length - 1].supply)} href={salesQuery(f, { tab: "monthly" })} />
        <Kpi label={t("sales.kpiThisYear")} value={won(thisYear.reduce((s, x) => s + (x.status === "normal" ? x.supply : 0), 0))} href={salesQuery(f, { tab: "customers" })} />
        <Kpi label={t("sales.kpiOpen")} value={won(totalOpen)} href={salesQuery(f, { tab: "receivables" })} testId="kpi-open" tone={receivables.some((r) => r.buckets.over90 > 0 || r.buckets.d90 > 0) ? "warn" : undefined} />
        <Kpi
          label={t("sales.kpiBacklog")}
          value={won(backlog.reduce((a, r) => a + r.backlog, 0))}
          href={salesQuery(f, { tab: "backlog" })}
          hint={t("sales.kpiBacklogHint")}
        />
      </div>

      <Card>
        <nav role="tablist" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
          {SALES_TABS.map((k) => (
            <Link
              key={k}
              role="tab"
              aria-selected={f.tab === k}
              href={`/sales${salesQuery(f, { tab: k })}`}
              className={cx(
                "-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-[15px] font-semibold",
                f.tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900",
              )}
            >
              {t(`sales.tabs.${k}`)}
            </Link>
          ))}
        </nav>

        {f.tab === "monthly" && <Monthly rows={monthly} />}
        {f.tab === "customers" && <Customers rows={salesByCustomer(thisYear)} names={names} year={today.slice(0, 4)} />}
        {f.tab === "receivables" && <Receivables rows={receivables} names={names} edit={edit} total={totalOpen} />}
        {f.tab === "backlog" && <Backlog rows={backlog} />}
        {f.tab === "ledger" && (
          <Ledger tab={f.tab} f={f} customers={customers.map((c) => ({ id: c.id, name: c.name }))} sales={ledger} payments={payments} edit={edit} />
        )}
      </Card>
    </>
  );
}

function Kpi({ label, value, href, hint, testId, tone }: { label: string; value: string; href: string; hint?: string; testId?: string; tone?: "warn" }) {
  return (
    <Link href={`/sales${href}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-300" data-testid={testId}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cx("mt-1 text-xl font-bold num", tone === "warn" && "text-amber-700")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Link>
  );
}

/** 월별 매출: 막대 1계열(범례 없음) + 같은 숫자의 표 */
function Monthly({ rows }: { rows: { month: string; supply: number; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.supply));
  const total = rows.reduce((s, r) => s + r.supply, 0);
  return (
    <div className="space-y-5">
      <div className="flex h-56 items-end gap-2 border-b border-slate-200 px-1" data-testid="monthly-bars" aria-hidden>
        {rows.map((r) => (
          <div key={r.month} className="group relative flex h-full flex-1 flex-col items-center justify-end">
            <span className="mb-1 hidden text-xs text-slate-600 num group-hover:block">{won(r.supply)}</span>
            <div
              className="w-full max-w-10 rounded-t-[4px] hover:opacity-80"
              style={{ height: `${(r.supply / max) * 85}%`, minHeight: r.supply > 0 ? 2 : 0, background: BAR }}
              title={`${r.month} ${won(r.supply)}원`}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-2 px-1 text-xs text-slate-500" aria-hidden>
        {rows.map((r) => (
          <span key={r.month} className="flex-1 text-center num">
            {r.month.slice(2).replace("-", ".")}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-[15px]" data-testid="monthly-table">
          <thead className="bg-slate-50 text-left text-sm text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">{t("sales.month")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("sales.count")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("sales.supply")}</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.month} className="border-t border-slate-100" data-testid="month-row" data-month={r.month}>
                <td className="px-3 py-2 num">{r.month}</td>
                <td className="px-3 py-2 text-right num">{r.count}</td>
                <td className="px-3 py-2 text-right num">{won(r.supply)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
            <tr>
              <td className="px-3 py-2">{t("sales.last12")}</td>
              <td className="px-3 py-2 text-right num">{rows.reduce((s, r) => s + r.count, 0)}</td>
              <td className="px-3 py-2 text-right num">{won(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function Customers({ rows, names, year }: { rows: { customerId: string; supply: number; share: number }[]; names: Map<string, string>; year: string }) {
  if (rows.length === 0) return <p className="text-slate-500">{t("sales.noSales")}</p>;
  return (
    <div className="space-y-2" data-testid="customer-share">
      <p className="mb-2 text-sm text-slate-500">{t("sales.customersHelp", { year })}</p>
      {rows.map((r) => (
        <div key={r.customerId} className="grid grid-cols-[10rem_1fr_9rem_4rem] items-center gap-3 text-[15px]" data-testid="customer-row">
          <span className="truncate font-semibold">{names.get(r.customerId) ?? "–"}</span>
          <div className="h-3 rounded bg-slate-100">
            <div className="h-3 rounded-r-[4px]" style={{ width: `${r.share * 100}%`, background: BAR }} title={`${won(r.supply)}원`} />
          </div>
          <span className="text-right num">{won(r.supply)}</span>
          <span className="text-right text-slate-600 num">{Math.round(r.share * 1000) / 10}%</span>
        </div>
      ))}
    </div>
  );
}

function Receivables({
  rows,
  names,
  edit,
  total,
}: {
  rows: ReturnType<typeof receivablesByCustomer>;
  names: Map<string, string>;
  edit: boolean;
  total: number;
}) {
  if (rows.length === 0) return <p className="text-slate-500">{t("sales.noOpen")}</p>;
  const sum = (k: (typeof AGING_BUCKETS)[number]) => rows.reduce((s, r) => s + r.buckets[k], 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-[15px]" data-testid="receivables">
        <thead className="bg-slate-50 text-sm text-slate-600">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">{t("orders.customer")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("sales.balance")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("sales.oldest")}</th>
            {AGING_BUCKETS.map((b) => (
              <th key={b} className="px-3 py-2 text-right font-semibold">
                {t(`sales.aging.${b}`)}
              </th>
            ))}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customerId} className="border-t border-slate-100" data-testid="receivable-row" data-customer={names.get(r.customerId)}>
              <td className="px-3 py-2 font-semibold">
                <Link href={`/sales?tab=ledger&customer=${r.customerId}`} className="text-brand-700 hover:underline">
                  {names.get(r.customerId) ?? "–"}
                </Link>
                <span className="ml-1 text-sm font-normal text-slate-500">({t("common.count", { n: r.count })})</span>
              </td>
              <td className="px-3 py-2 text-right font-semibold num" data-testid="balance">
                {won(r.balance)}
              </td>
              <td className={cx("px-3 py-2 text-right num", r.oldestDays > 60 && "font-semibold text-bad")}>{t("sales.daysN", { n: r.oldestDays })}</td>
              {AGING_BUCKETS.map((b) => (
                <td key={b} className={cx("px-3 py-2 text-right num", r.buckets[b] === 0 && "text-slate-300", r.buckets[b] > 0 && (b === "d90" || b === "over90") && "font-semibold text-bad")}>
                  {won(r.buckets[b])}
                </td>
              ))}
              <td className="px-3 py-2 text-right">
                {edit && (
                  <Link href={`/sales/payments/new?customer=${r.customerId}`} className="text-sm font-semibold text-brand-700 hover:underline">
                    {t("sales.newPayment")}
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr>
            <td className="px-3 py-2">{t("common.total")}</td>
            <td className="px-3 py-2 text-right num">{won(total)}</td>
            <td />
            {AGING_BUCKETS.map((b) => (
              <td key={b} className="px-3 py-2 text-right num">
                {won(sum(b))}
              </td>
            ))}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Backlog({ rows }: { rows: Awaited<ReturnType<typeof getBacklog>> }) {
  if (rows.length === 0) return <p className="text-slate-500">{t("sales.noBacklog")}</p>;
  const s = (k: "amount" | "supply" | "backlog") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-sm text-slate-500">{t("sales.backlogHelp")}</p>
      <table className="w-full whitespace-nowrap text-[15px]" data-testid="backlog">
        <thead className="bg-slate-50 text-sm text-slate-600">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">{t("orders.orderNo")}</th>
            <th className="px-3 py-2 text-left font-semibold">{t("orders.customer")}</th>
            <th className="px-3 py-2 text-left font-semibold">{t("orders.partName")}</th>
            <th className="px-3 py-2 text-left font-semibold">{t("orders.dueDate")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("orders.amount")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("orders.sales")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("sales.backlog")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-100" data-testid="backlog-row" data-order={r.orderNo}>
              <td className="px-3 py-2 font-mono text-sm">
                <Link href={`/orders/${r.id}`} className="font-semibold text-brand-700 hover:underline">
                  {r.orderNo}
                </Link>
              </td>
              <td className="px-3 py-2">{r.customerName}</td>
              <td className="px-3 py-2">{r.partName}</td>
              <td className="px-3 py-2 num">{r.dueDate}</td>
              <td className="px-3 py-2 text-right num">{won(r.amount)}</td>
              <td className="px-3 py-2 text-right num">{won(r.supply)}</td>
              <td className={cx("px-3 py-2 text-right font-semibold num", r.backlog < 0 && "text-bad")} data-testid="backlog-amount">
                {won(r.backlog)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr>
            <td className="px-3 py-2" colSpan={4}>
              {t("common.total")} · {t("common.count", { n: rows.length })}
            </td>
            <td className="px-3 py-2 text-right num">{won(s("amount"))}</td>
            <td className="px-3 py-2 text-right num">{won(s("supply"))}</td>
            <td className="px-3 py-2 text-right num" data-testid="backlog-total">
              {won(s("backlog"))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Ledger({
  tab,
  f,
  customers,
  sales,
  payments,
  edit,
}: {
  tab: SalesTab;
  f: ReturnType<typeof readSalesFilters>;
  customers: { id: string; name: string }[];
  sales: SaleRow[];
  payments: Awaited<ReturnType<typeof listPayments>>;
  edit: boolean;
}) {
  return (
    <div className="space-y-6">
      <form method="get" className="grid gap-2 sm:grid-cols-[14rem_10rem_10rem_auto]">
        <input type="hidden" name="tab" value={tab} />
        <Select name="customer" defaultValue={f.customer ?? ""} aria-label={t("orders.customer")} className="max-w-full">
          <option value="">
            {t("orders.customer")}: {t("common.all")}
          </option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Input name="from" type="date" defaultValue={f.from ?? ""} aria-label={t("sales.from")} />
        <Input name="to" type="date" defaultValue={f.to ?? ""} aria-label={t("sales.to")} />
        <button type="submit" className={buttonClass("primary")}>
          {t("common.filter")}
        </button>
      </form>

      <section>
        <h2 className="mb-2 text-lg font-bold">
          {t("sales.salesList")} <span className="text-base font-medium text-slate-500">({sales.length})</span>
        </h2>
        <SalesTable rows={sales} edit={edit} />
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">
          {t("sales.paymentList")} <span className="text-base font-medium text-slate-500">({payments.length})</span>
        </h2>
        <PaymentsTable rows={payments} edit={edit} />
      </section>
    </div>
  );
}

