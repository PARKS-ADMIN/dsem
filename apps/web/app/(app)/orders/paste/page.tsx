import type { Metadata } from "next";
import Link from "next/link";
import { PasteImport } from "@/components/orders/paste-import";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getPartners } from "@/lib/data/partners";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("orders.paste.title") };
export const instant = false;

/** S20 [엑셀에서 붙여넣기] — 수주 여러 건 한 번에 */
export default async function OrdersPastePage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const partners = await getPartners(ctx.company.id);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/orders" className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader title={t("orders.paste.title")} description={t("orders.paste.description")} />
      <PasteImport customers={partners.map((p) => p.name)} today={kstToday()} />
    </>
  );
}
