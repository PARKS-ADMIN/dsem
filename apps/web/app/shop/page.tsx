import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut } from "@/app/(auth)/actions";
import { ShopHeader } from "@/components/shop/shop-header";
import { ShopHome } from "@/components/shop/shop-home";
import { WorkerPicker } from "@/components/shop/worker-picker";
import { Alert, buttonClass } from "@/components/ui";
import { kioskSwitchWorker } from "@/lib/actions/shop";
import { getMyTasks, getOpenLog, getRecentMolds, getShopRefs } from "@/lib/data/shop";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { getShopState } from "@/lib/shop/session";

export const metadata: Metadata = { title: t("nav.shop") };
export const instant = false;

/** S40 현장 작업 홈 (태블릿·폰, 큰 버튼) */
export default async function ShopPage({ searchParams }: PageProps<"/shop">) {
  const state = await getShopState();
  const sp = await searchParams;

  if (state.kind === "login") redirect("/login?next=/shop");
  if (state.kind === "pending") redirect("/start");

  if (state.kind === "unlinked") {
    return (
      <>
        <ShopHeader company={state.company.name} />
        <main className="mx-auto max-w-2xl space-y-4 p-4">
          <Alert tone="warn">{t("shop.unlinked")}</Alert>
          <div className="flex flex-wrap gap-3">
            {state.role === "admin" && (
              <Link href="/settings/kiosk" className={buttonClass("primary", "xl")}>
                {t("kiosk.registerHere")}
              </Link>
            )}
            <Link href={state.role === "worker" ? "/molds" : "/"} className={buttonClass("secondary", "xl")}>
              {t("shop.office")}
            </Link>
          </div>
        </main>
      </>
    );
  }

  if (state.kind === "pick") {
    return (
      <>
        <ShopHeader company={state.company.name} device={state.device.name} />
        <main className="mx-auto max-w-4xl p-4">
          <WorkerPicker workers={state.workers} />
        </main>
      </>
    );
  }

  const { actor, company } = state;
  const today = kstToday();
  const [open, tasks, recent, refs] = await Promise.all([
    getOpenLog(company.id, actor.workerId),
    getMyTasks(company.id, actor.workerId, today),
    getRecentMolds(company.id, actor.workerId),
    getShopRefs(company.id),
  ]);

  return (
    <>
      <ShopHeader
        company={company.name}
        device={actor.deviceName}
        worker={actor.workerName}
        action={
          actor.mode === "kiosk" ? (
            <form action={kioskSwitchWorker}>
              <button type="submit" className={buttonClass("secondary")}>
                {t("shop.switchWorker")}
              </button>
            </form>
          ) : (
            <div className="flex gap-2">
              <Link href={actor.role === "worker" ? "/molds" : "/"} className={buttonClass("ghost")}>
                {t("shop.office")}
              </Link>
              <form action={signOut}>
                <button type="submit" className={buttonClass("secondary")}>
                  {t("common.logout")}
                </button>
              </form>
            </div>
          )
        }
      />
      <main className="mx-auto max-w-4xl p-4">
        <ShopHome
          open={open}
          tasks={tasks}
          recent={recent}
          refs={refs}
          lunch={{ lunchStart: company.lunch_start.slice(0, 5), lunchEnd: company.lunch_end.slice(0, 5) }}
          saved={sp.saved === "1"}
        />
      </main>
    </>
  );
}
