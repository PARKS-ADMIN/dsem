import type { Metadata } from "next";
import { EquipmentEditor } from "@/components/settings/equipment-editor";
import { Card, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getEquipmentRows } from "@/lib/data/settings";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("settings.equipment") };
export const instant = false;

export default async function EquipmentSettingsPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const rows = await getEquipmentRows(ctx.company.id);
  return (
    <>
      <PageHeader title={t("settings.equipment")} description={t("onboarding.equipmentBody")} />
      <Card>
        <EquipmentEditor initial={rows} />
      </Card>
    </>
  );
}
