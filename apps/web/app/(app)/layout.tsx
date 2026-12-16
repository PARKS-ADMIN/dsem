import { signOut } from "@/app/(auth)/actions";
import { AppShell } from "@/components/app-shell";
import { after } from "next/server";
import { markAllNotificationsRead, switchCompany } from "@/lib/actions/settings";
import { requireMember } from "@/lib/auth";
import { t, tList } from "@/lib/i18n";
import { navFor } from "@/lib/nav";
import { refreshNotifications } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";

// 로그인 세션을 읽는 업무 화면은 매 요청마다 서버에서 그린다 (docs/DECISIONS.md D-002)
export const instant = false;

const bellTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requireMember();
  const supabase = await createClient();
  const [{ count }, { data: recent }] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", ctx.userId).is("read_at", null),
    supabase
      .from("notifications")
      .select("id,title,body,read_at,created_at")
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);
  // 시간이 지나서 생기는 알림은 화면을 보낸 뒤 점검한다 (회사별 5분에 한 번, D-071)
  const companyId = ctx.company.id;
  after(() => refreshNotifications(companyId));
  const bellItems = (recent ?? []).map((n) => ({
    id: n.id as string,
    title: n.title as string,
    body: (n.body as string | null) ?? null,
    read: !!n.read_at,
    time: bellTime.format(new Date(n.created_at as string)),
  }));

  const companies = ctx.memberships
    .filter((m) => m.status === "active" && m.company)
    .map((m) => ({ id: m.company_id, name: m.company!.name }));

  return (
    <AppShell
      items={navFor(ctx.role).map((i) => ({ key: i.key, href: i.href, label: t(`nav.${i.key}`), milestone: i.milestone, also: i.also }))}
      soonLabel={t("common.soon")}
      companyName={ctx.company.name}
      companies={companies}
      currentCompanyId={ctx.company.id}
      switchLabel={t("nav.switchCompany")}
      switchAction={switchCompany}
      userName={ctx.profile.name || ctx.email || ""}
      roleLabel={t(`roles.${ctx.role}`)}
      unread={count ?? 0}
      bellItems={bellItems}
      bellLabels={{
        title: t("notifications.title"),
        empty: t("notifications.empty"),
        markAll: t("notifications.markAll"),
        all: t("notifications.all"),
        unreadAria: t("notifications.unreadAria", { n: count ?? 0 }),
      }}
      markAllAction={markAllNotificationsRead}
      bannerLabels={{ offline: t("pwa.offlineBanner"), newVersion: t("pwa.newVersion"), reload: t("pwa.reload") }}
      searchPlaceholder={t("nav.aiSearch")}
      aiExamples={tList(ctx.role === "worker" ? "ai.examplesWorker" : "ai.examplesOffice")}
      logoutLabel={t("common.logout")}
      logoutAction={signOut}
    >
      {children}
    </AppShell>
  );
}
