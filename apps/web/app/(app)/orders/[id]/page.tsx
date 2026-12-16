import { dDayLabel, daysBetween, vatOf } from "@mes/core";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { DueBadge, MoldStatusBadge, OrderStatusBadge, ProgressBar, SignalDot } from "@/components/status";
import { AuditLink } from "@/components/audit-link";
import { Alert, Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { setOrderStatus } from "@/lib/actions/orders";
import { canEdit, requireMember } from "@/lib/auth";
import { getOrder } from "@/lib/data/orders";
import { refreshStaleMetrics } from "@/lib/metrics";
import { kstToday, shortDate, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("orders.title") };
export const instant = false;

/** S22 수주 상세 */
export default async function OrderDetailPage({ params, searchParams }: PageProps<"/orders/[id]">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const { id } = await params;
  const sp = await searchParams;
  await refreshStaleMetrics(ctx.company.id);
  const order = await getOrder(ctx.company.id, id);
  if (!order) notFound();
  const today = kstToday();
  const days = daysBetween(today, order.due_date);
  const live = order.molds.filter((m) => m.status !== "cancelled");
  const cancelled = order.molds.length - live.length;
  const allocated = live.reduce((s, m) => s + m.amount, 0);
  const edit = canEdit(ctx.role);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/orders" className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader
        title={`${order.order_no} · ${order.part_name}`}
        description={[order.customer?.name, order.project_name, order.part_no].filter(Boolean).join(" · ")}
        actions={
          <>
            <AuditLink table="orders" row={order.id} />
            {edit && (
              <>
                <Link href={`/molds/new?order=${order.id}`} className={buttonClass("secondary")}>
                  {t("orders.addMoldToOrder")}
                </Link>
                <Link href={`/orders/${order.id}/edit`} className={buttonClass("primary")}>
                  {t("orders.edit")}
                </Link>
              </>
            )}
          </>
        }
      />
      {sp.saved && (
        <div className="mb-4">
          <Alert tone="ok">{t("orders.saved")}</Alert>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label={t("orders.status")}>
          <OrderStatusBadge status={order.status} />
        </Summary>
        <Summary label={t("orders.dueDate")}>
          <span className="num">{order.due_date}</span> {order.status === "in_progress" && <DueBadge days={days} label={dDayLabel(today, order.due_date)} />}
        </Summary>
        <Summary label={t("orders.amount")} sub={t("orders.vat", { vat: won(vatOf(order.amount)), total: won(order.amount + vatOf(order.amount)) })}>
          <span className="num">{won(order.amount)}</span>
        </Summary>
        <Summary label={t("orders.progress")}>
          <ProgressBar value={order.progress} />
        </Summary>
      </div>

      <Card>
        <CardTitle>
          {t("orders.moldList")} <span className="text-base font-medium text-slate-500">({live.length})</span>
        </CardTitle>
        {live.length > 0 && allocated !== order.amount && (
          <div className="mb-3">
            <Alert tone="warn">{t("orders.allocMismatch", { diff: `${allocated - order.amount > 0 ? "+" : ""}${won(allocated - order.amount)}` })}</Alert>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[15px]">
            <thead className="text-left text-sm text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="w-10 px-2 py-2" aria-label={t("molds.signal")} />
                <th className="px-2 py-2 font-semibold">{t("molds.moldNo")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.op")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.dieType")}</th>
                <th className="px-2 py-2 font-semibold">{t("orders.moldName")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.dueDate")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.expected")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.progress")}</th>
                <th className="px-2 py-2 font-semibold">{t("molds.status")}</th>
                <th className="px-2 py-2 text-right font-semibold">{t("orders.moldAmount")}</th>
              </tr>
            </thead>
            <tbody>
              {order.molds.map((m) => (
                <tr key={m.id} className={m.status === "cancelled" ? "border-b border-slate-100 opacity-50" : "border-b border-slate-100 hover:bg-brand-50/50"}>
                  <td className="px-2 py-2.5">
                    <SignalDot signal={m.signal} />
                  </td>
                  <td className="px-2 py-2.5 font-mono text-sm">
                    <Link href={`/molds/${m.id}`} className="font-semibold text-brand-700 hover:underline">
                      {m.mold_no}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5">{m.op_no ?? "–"}</td>
                  <td className="px-2 py-2.5">{t(`enums.dieType.${m.die_type}`)}</td>
                  <td className="px-2 py-2.5">{m.name}</td>
                  <td className="px-2 py-2.5 num">{shortDate(m.due_date, today)}</td>
                  <td className="px-2 py-2.5 num">{shortDate(m.expected_finish, today)}</td>
                  <td className="px-2 py-2.5">
                    <ProgressBar value={m.progress_pct} />
                  </td>
                  <td className="px-2 py-2.5">
                    <MoldStatusBadge status={m.status} />
                  </td>
                  <td className="px-2 py-2.5 text-right num">{won(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {cancelled > 0 && <p className="mt-2 text-sm text-slate-500">{t("enums.moldStatus.cancelled")} {t("common.count", { n: cancelled })}</p>}
      </Card>

      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {[
          [t("orders.salesTab"), t("orders.salesSoon")],
          [t("orders.changesTab"), t("common.comingIn", { m: "M4" })],
          [t("orders.attachTab"), t("orders.attachSoon")],
        ].map(([title, body]) => (
          <div key={title} className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
            <p className="font-semibold text-slate-700">{title}</p>
            <p className="mt-1">{body}</p>
          </div>
        ))}
      </div>

      {order.memo && (
        <Card className="mt-5">
          <CardTitle>{t("orders.memo")}</CardTitle>
          <p className="whitespace-pre-wrap text-[15px]">{order.memo}</p>
        </Card>
      )}

      {edit && order.status !== "cancelled" && (
        <form action={setOrderStatus} className="mt-6">
          <input type="hidden" name="order_id" value={order.id} />
          <input type="hidden" name="status" value="cancelled" />
          <ConfirmButton variant="danger" message={t("common.confirmCancel")}>
            {t("orders.cancelOrder")}
          </ConfirmButton>
        </form>
      )}
    </>
  );
}

function Summary({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xl font-bold">{children}</div>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
