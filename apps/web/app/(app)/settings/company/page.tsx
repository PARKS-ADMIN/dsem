import type { Metadata } from "next";
import { CompanyForm } from "@/components/settings/company-form";
import { Card, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getDefaultRate } from "@/lib/data/settings";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("settings.company") };
export const instant = false;

export default async function CompanySettingsPage() {
  const ctx = await requireMember({ roles: ["admin"] });
  return (
    <>
      <PageHeader title={t("settings.company")} />
      <Card>
        <CompanyForm company={ctx.company} defaultRate={await getDefaultRate(ctx.company.id)} />
      </Card>
    </>
  );
}
