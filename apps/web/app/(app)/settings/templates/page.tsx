import type { Metadata } from "next";
import { TemplateEditor } from "@/components/settings/template-editor";
import { Card, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getTemplates } from "@/lib/data/settings";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("settings.templates") };
export const instant = false;

export default async function TemplatesSettingsPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  return (
    <>
      <PageHeader title={t("settings.templates")} description={t("onboarding.templateBody")} />
      <Card>
        <TemplateEditor templates={await getTemplates(ctx.company.id)} />
      </Card>
    </>
  );
}
