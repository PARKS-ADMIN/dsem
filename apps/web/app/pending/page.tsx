import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui";
import { signOut } from "@/app/(auth)/actions";
import { getContext } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { AutoRefresh } from "./auto-refresh";

export const metadata: Metadata = { title: t("pending.title") };
export const instant = false;

export default async function PendingPage() {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const m = ctx.membership;
  if (m?.status === "active") redirect("/");
  if (m?.status !== "pending") redirect("/start");

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6">
      <Logo />
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-brand-500" />
        </div>
        <h1 className="mb-3 text-2xl font-bold">{t("pending.title")}</h1>
        <p className="text-[15px] leading-relaxed text-slate-700">
          {t("pending.body", { company: m.company?.name ?? "" })}
        </p>
        <AutoRefresh label={t("pending.checking")} />
      </div>
      <form action={signOut}>
        <Button type="submit" variant="ghost">
          {t("common.logout")}
        </Button>
      </form>
    </main>
  );
}
