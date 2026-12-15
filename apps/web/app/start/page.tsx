import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { Alert, buttonClass } from "@/components/ui";
import { getContext } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: t("start.title") };
export const instant = false;

/**
 * 로그인 직후 항상 거치는 갈림길.
 * 승인된 소속 → 홈 / 승인 대기 → /pending / 소속 없음 → 새 회사 만들기 또는 초대코드 합류
 */
export default async function StartPage() {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const m = ctx.membership;
  if (m?.status === "active") redirect("/");
  if (m?.status === "pending") redirect("/pending");

  const metaCode = typeof ctx.userMeta.invite_code === "string" ? ctx.userMeta.invite_code : "";
  const preferJoin = ctx.userMeta.signup_mode === "join";
  const blocked = ctx.memberships.find((x) => x.status === "rejected" || x.status === "disabled");

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-4 py-10">
      <Logo />
      <h1 className="text-2xl font-bold">{t("start.title")}</h1>
      {blocked && <Alert tone="warn">{t("start.rejected", { company: blocked.company?.name ?? "" })}</Alert>}
      <div className={`grid gap-4 sm:grid-cols-2 ${preferJoin ? "[&>*:first-child]:order-2" : ""}`}>
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold">{t("start.createTitle")}</h2>
          <p className="flex-1 text-[15px] text-slate-600">{t("start.createBody")}</p>
          <Link href="/onboarding" className={buttonClass("primary", "lg")}>
            {t("start.createButton")}
          </Link>
        </section>
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold">{t("start.joinTitle")}</h2>
          <p className="text-[15px] text-slate-600">{t("start.joinBody")}</p>
          <JoinForm defaultCode={metaCode} />
        </section>
      </div>
    </main>
  );
}
