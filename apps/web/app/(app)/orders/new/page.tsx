import type { Metadata } from "next";
import { OrderForm } from "@/components/orders/order-form";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getPartners } from "@/lib/data/partners";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("orders.newTitle") };
export const instant = false;

/** S21 수주 등록 */
export default async function NewOrderPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const customers = await getPartners(ctx.company.id, { customersOnly: true, activeOnly: true });
  return (
    <>
      <PageHeader title={t("orders.newTitle")} />
      <OrderForm
        cancelHref="/orders"
        customers={customers.map((c) => ({ id: c.id, name: c.name }))}
        initial={{
          customer_id: customers.length === 1 ? customers[0].id : "",
          order_date: kstToday(),
          project_name: "",
          part_no: "",
          part_name: "",
          due_date: "",
          amount: "",
          memo: "",
          molds: [{ op_no: "OP10", die_type: "draw", name: "", amount: "" }],
        }}
      />
    </>
  );
}
