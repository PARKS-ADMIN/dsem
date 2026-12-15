import type { Metadata } from "next";
import Link from "next/link";
import { NewMoldForm } from "@/components/molds/new-mold-form";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getOrderOptions } from "@/lib/data/orders";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("molds.newTitle") };
export const instant = false;

/** S30 [+ 금형 등록] */
export default async function NewMoldPage({ searchParams }: PageProps<"/molds/new">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const orderId = typeof sp.order === "string" ? sp.order : undefined;
  const orders = await getOrderOptions(ctx.company.id);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={orderId ? `/orders/${orderId}` : "/molds"} className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader title={t("molds.newTitle")} description={t("molds.newHelp")} />
      <NewMoldForm orders={orders} orderId={orders.some((o) => o.id === orderId) ? orderId : undefined} />
    </>
  );
}
