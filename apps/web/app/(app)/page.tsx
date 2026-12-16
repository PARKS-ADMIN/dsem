import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { countOverduePurchaseOrders, notifyOverduePurchaseOrders } from "@/lib/data/procurement";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: t("nav.home") };
export const instant = false;

/** S10 홈 — M0 에서는 설정 현황과 가입 승인만. 오늘 할 일 카드는 M1~M4 에서 채운다 */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const ctx = await requireMember();
  const sp = await searchParams;
  // 현장 작업자의 홈은 S40 현장 작업 화면 (PRD 7.1)
  if (ctx.role === "worker" && !sp.denied) redirect("/shop");
  const supabase = await createClient();
  const cid = ctx.company.id;
  const isAdmin = ctx.role === "admin";

  if (ctx.role !== "worker") await notifyOverduePurchaseOrders(cid);
  const [equipment, workers, members, pending, overduePo] = await Promise.all([
    supabase.from("equipment").select("id", { count: "exact", head: true }).eq("company_id", cid).eq("active", true),
    supabase.from("workers").select("id", { count: "exact", head: true }).eq("company_id", cid).eq("active", true),
    isAdmin
      ? supabase.from("memberships").select("id", { count: "exact", head: true }).eq("company_id", cid).eq("status", "active")
      : Promise.resolve({ count: null }),
    isAdmin
      ? supabase.from("memberships").select("id", { count: "exact", head: true }).eq("company_id", cid).eq("status", "pending")
      : Promise.resolve({ count: null }),
    ctx.role === "worker" ? Promise.resolve(0) : countOverduePurchaseOrders(cid, kstToday()),
  ]);

  return (
    <>
      <PageHeader title={t("home.welcome", { name: ctx.profile.name || "" })} description={ctx.company.name} />
      {sp.denied && <div className="mb-4"><Alert tone="warn">{t("common.noPermission")}</Alert></div>}

      {ctx.role === "worker" ? (
        <div className="space-y-3">
          <Alert tone="info">{t("home.workerHome")}</Alert>
          <Link href="/shop" className={buttonClass("primary", "lg")}>
            {t("home.goShop")}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardTitle
              action={
                <Link href="/procurement" className={buttonClass("secondary")}>
                  {t("nav.procurement")}
                </Link>
              }
            >
              {t("home.overduePo")}
            </CardTitle>
            <p className={`text-4xl font-extrabold num ${overduePo > 0 ? "text-bad" : "text-brand-900"}`} data-testid="home-overdue-po">
              {t("common.count", { n: overduePo })}
            </p>
          </Card>
          {isAdmin && (
            <Card>
              <CardTitle
                action={
                  <Link href="/settings/users" className={buttonClass("secondary")}>
                    {t("settings.users")}
                  </Link>
                }
              >
                {t("home.pendingApprovals")}
              </CardTitle>
              <p className="text-4xl font-extrabold num text-brand-900">{t("home.people", { n: pending.count ?? 0 })}</p>
            </Card>
          )}
          <Card>
            <CardTitle>{t("home.setupProgress")}</CardTitle>
            <dl className="grid grid-cols-3 gap-3 text-center">
              <Stat label={t("home.equipmentCount")} value={t("home.units", { n: equipment.count ?? 0 })} href="/settings/equipment" />
              <Stat label={t("home.workerCount")} value={t("home.people", { n: workers.count ?? 0 })} href="/settings/workers" />
              {isAdmin && <Stat label={t("home.memberCount")} value={t("home.people", { n: members.count ?? 0 })} href="/settings/users" />}
            </dl>
          </Card>
          <div className="lg:col-span-2">
            <Alert tone="info">{t("home.nextMilestone")}</Alert>
          </div>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <Link href={href} className="rounded-lg border border-slate-200 p-3 hover:border-brand-500">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-bold num">{value}</dd>
    </Link>
  );
}
