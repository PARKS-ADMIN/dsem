import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ChevronRight, Coins, Gauge, Handshake, History, KeyRound, ListChecks, PlugZap, Tablet, Users } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("settings.title") };
export const instant = false;

export default async function SettingsPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const items = [
    { href: "/settings/company", label: t("settings.company"), icon: Building2, admin: true },
    { href: "/settings/users", label: t("settings.users"), icon: Users, admin: true },
    { href: "/settings/workers", label: t("settings.workers"), icon: KeyRound, admin: false },
    { href: "/settings/kiosk", label: t("settings.kiosk"), icon: Tablet, admin: true },
    { href: "/settings/equipment", label: t("settings.equipment"), icon: Gauge, admin: false },
    { href: "/settings/api-keys", label: t("settings.apiKeys"), icon: PlugZap, admin: true },
    { href: "/settings/templates", label: t("settings.templates"), icon: ListChecks, admin: false },
    { href: "/settings/rates", label: t("settings.rates"), icon: Coins, admin: false },
    { href: "/partners", label: t("settings.partners"), icon: Handshake, admin: false },
    { href: "/settings/audit", label: t("settings.audit"), icon: History, admin: false },
  ].filter((i) => !i.admin || ctx.role === "admin");

  return (
    <>
      <PageHeader title={t("settings.title")} />
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-16 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm hover:border-brand-500">
              <Icon className="h-5 w-5 text-brand-600" aria-hidden />
              <span className="flex-1 text-[15px] font-semibold">{label}</span>
              <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
