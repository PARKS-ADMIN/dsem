import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ChevronRight, Coins, Download, Gauge, Handshake, History, KeyRound, ListChecks, PlugZap, Tablet, Users } from "lucide-react";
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
      {ctx.role === "admin" && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-[17px] font-bold">{t("settings.export.title")}</h2>
          <p className="mt-1 text-[15px] text-slate-600">{t("settings.export.desc")}</p>
          <a
            href="/settings/export"
            download
            data-testid="export-all"
            className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-lg bg-brand-600 px-4 text-[15px] font-semibold text-white hover:bg-brand-700"
          >
            <Download className="h-5 w-5" aria-hidden />
            {t("settings.export.button")}
          </a>
        </section>
      )}
    </>
  );
}
