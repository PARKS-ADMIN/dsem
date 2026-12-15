import type { Metadata } from "next";
import { WorkersPanel } from "@/components/settings/workers-panel";
import { Card, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getMembers, getWorkers } from "@/lib/data/settings";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("settings.workers") };
export const instant = false;

export default async function WorkersSettingsPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const [{ workers, withPin }, members] = await Promise.all([getWorkers(ctx.company.id), getMembers(ctx.company.id)]);
  const accounts = members
    .filter((m) => m.status === "active")
    .map((m) => ({ userId: m.userId, label: m.email ? `${m.name} (${m.email})` : m.name }));
  return (
    <>
      <PageHeader title={t("settings.workers")} description={t("onboarding.inviteBody")} />
      <Card>
        <WorkersPanel workers={workers} withPin={withPin} accounts={accounts} />
      </Card>
    </>
  );
}
