import { signOut } from "@/app/(auth)/actions";
import { AppShell } from "@/components/app-shell";
import { switchCompany } from "@/lib/actions/settings";
import { requireMember } from "@/lib/auth";
import { t, tList } from "@/lib/i18n";
import { navFor } from "@/lib/nav";
import { createClient } from "@/lib/supabase/server";

// 로그인 세션을 읽는 업무 화면은 매 요청마다 서버에서 그린다 (docs/DECISIONS.md D-002)
export const instant = false;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requireMember();
  const supabase = await createClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .is("read_at", null);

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
      searchPlaceholder={t("nav.aiSearch")}
      aiExamples={tList(ctx.role === "worker" ? "ai.examplesWorker" : "ai.examplesOffice")}
      logoutLabel={t("common.logout")}
      logoutAction={signOut}
    >
      {children}
    </AppShell>
  );
}
