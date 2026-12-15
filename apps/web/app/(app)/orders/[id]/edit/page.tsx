import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderForm } from "@/components/orders/order-form";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getOrder } from "@/lib/data/orders";
import { getPartners } from "@/lib/data/partners";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("orders.editTitle") };
export const instant = false;

/** S21 수주 수정 */
export default async function EditOrderPage({ params }: PageProps<"/orders/[id]/edit">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const { id } = await params;
  const [order, customers] = await Promise.all([getOrder(ctx.company.id, id), getPartners(ctx.company.id, { customersOnly: true })]);
  if (!order) notFound();
  const list = customers.filter((c) => c.active || c.id === order.customer?.id).map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <PageHeader title={`${t("orders.editTitle")} · ${order.order_no}`} />
      <OrderForm
        cancelHref={`/orders/${order.id}`}
        customers={list}
        initial={{
          id: order.id,
          customer_id: order.customer?.id ?? "",
          order_date: order.order_date,
          project_name: order.project_name ?? "",
          part_no: order.part_no ?? "",
          part_name: order.part_name,
          due_date: order.due_date,
          amount: order.amount,
          memo: order.memo ?? "",
          status: order.status,
          molds: order.molds
            .filter((m) => m.status !== "cancelled")
            .map((m) => ({ id: m.id, mold_no: m.mold_no, op_no: m.op_no ?? "", die_type: m.die_type, name: m.name === order.part_name ? "" : m.name, amount: m.amount })),
        }}
      />
    </>
  );
}
