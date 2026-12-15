import type { Metadata } from "next";
import { PartnersEditor } from "@/components/partners/partners-editor";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getOrderCountsByPartner, getPartners } from "@/lib/data/partners";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("partners.title") };
export const instant = false;

/** S54 거래처 관리 */
export default async function PartnersPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const [partners, counts] = await Promise.all([getPartners(ctx.company.id), getOrderCountsByPartner(ctx.company.id)]);
  return (
    <>
      <PageHeader title={t("partners.title")} description={t("partners.description")} />
      <PartnersEditor partners={partners} orderCounts={counts} />
    </>
  );
}
