import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { KioskRegisterForm } from "@/components/settings/kiosk-register-form";
import { Alert, Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { revokeKiosk } from "@/lib/actions/shop";
import { requireMember } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { getKioskDevice } from "@/lib/shop/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: t("settings.kiosk") };
export const instant = false;

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** 설정 › 현장 단말 (PRD S100, 4.3) — 관리자만 */
export default async function KioskSettingsPage() {
  const ctx = await requireMember({ roles: ["admin"] });
  const supabase = await createClient();
  const [{ data: devices }, here] = await Promise.all([
    supabase
      .from("kiosk_devices")
      .select("id,name,last_seen_at,created_at")
      .eq("company_id", ctx.company.id)
      .eq("active", true)
      .order("created_at"),
    getKioskDevice(),
  ]);
  const thisDevice = here && here.company_id === ctx.company.id ? here : null;

  return (
    <>
      <PageHeader title={t("kiosk.title")} description={t("kiosk.help")} />
      <div className="space-y-6">
        <Card>
          {thisDevice ? (
            <div className="space-y-3">
              <Alert tone="ok">{t("kiosk.thisDevice", { name: thisDevice.name })}</Alert>
              <Link href="/shop" className={buttonClass("primary", "lg")}>
                {t("kiosk.openShop")}
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[15px] text-slate-600">{t("kiosk.thisDeviceNot")}</p>
              <KioskRegisterForm />
            </div>
          )}
        </Card>

        <Card>
          <CardTitle>{t("kiosk.list")}</CardTitle>
          {(devices ?? []).length === 0 ? (
            <p className="text-slate-500">{t("kiosk.noDevices")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {(devices ?? []).map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
                  <span className="text-[15px] font-semibold">{d.name}</span>
                  <span className="text-sm text-slate-500">
                    {t("kiosk.lastSeen")}: {d.last_seen_at ? fmt(d.last_seen_at) : t("kiosk.never")}
                  </span>
                  <form action={revokeKiosk} className="ml-auto">
                    <input type="hidden" name="id" value={d.id} />
                    <ConfirmButton variant="danger" message={t("kiosk.revokeConfirm")}>
                      {t("kiosk.revoke")}
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
