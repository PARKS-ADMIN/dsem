import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FinishForm } from "@/components/shop/finish-form";
import { ShopHeader } from "@/components/shop/shop-header";
import { describeLog, getShopRefs } from "@/lib/data/shop";
import { t } from "@/lib/i18n";
import { getShopState } from "@/lib/shop/session";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: t("shop.finish.title") };
export const instant = false;

/** S41 작업 종료 입력 */
export default async function FinishPage({ params }: PageProps<"/shop/finish/[logId]">) {
  const { logId } = await params;
  const state = await getShopState();
  if (state.kind !== "actor") redirect("/shop");
  const { actor, company } = state;

  const { data: log } = /^[0-9a-f-]{36}$/.test(logId)
    ? await createAdminClient()
        .from("work_logs")
        .select("id,mold_task_id,equipment_id,started_at,ended_at")
        .eq("company_id", company.id)
        .eq("worker_id", actor.workerId)
        .eq("id", logId)
        .maybeSingle()
    : { data: null };
  if (!log || log.ended_at) redirect("/shop");

  const [view, refs] = await Promise.all([describeLog(company.id, log), getShopRefs(company.id)]);
  if (!view) redirect("/shop");

  return (
    <>
      <ShopHeader company={company.name} device={actor.deviceName} worker={actor.workerName} />
      <main className="mx-auto max-w-3xl p-4">
        <FinishForm
          log={view}
          defectTypes={refs.defectTypes}
          lunch={{ lunchStart: company.lunch_start.slice(0, 5), lunchEnd: company.lunch_end.slice(0, 5) }}
        />
      </main>
    </>
  );
}
