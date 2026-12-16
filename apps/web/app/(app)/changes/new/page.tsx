import type { Metadata } from "next";
import { ChangeForm } from "@/components/changes/change-form";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getChangeFormOptions, getMoldTaskOptions } from "@/lib/data/changes";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { CHANGE_TYPES, type ChangeType } from "@/lib/types";

export const metadata: Metadata = { title: t("changes.newTitle") };
export const instant = false;

/** S61 변경 등록. ?mold=… 이면 금형을 미리 고른다 (금형 상세 '변경이력' 탭에서) */
export default async function NewChangePage({ searchParams }: PageProps<"/changes/new">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const opts = await getChangeFormOptions(ctx.company.id);
  const moldId = typeof sp.mold === "string" && opts.molds.some((m) => m.id === sp.mold) ? sp.mold : "";
  const tasks = moldId ? await getMoldTaskOptions(ctx.company.id, moldId) : [];
  const type: ChangeType = CHANGE_TYPES.includes(sp.type as ChangeType) ? (sp.type as ChangeType) : "eo";

  return (
    <>
      <PageHeader title={t("changes.newTitle")} description={t("changes.newHelp")} />
      <ChangeForm
        cancelHref={moldId ? `/molds/${moldId}?tab=changes` : "/changes"}
        molds={opts.molds}
        tasks={tasks}
        defectTypes={opts.defectTypes}
        members={opts.members}
        moldLocked={false}
        initial={{
          mold_id: moldId,
          type,
          title: "",
          description: "",
          requester: type === "customer_request" ? "customer" : "internal",
          requested_on: kstToday(),
          tryout_round: "",
          task_id: "",
          defect_type_id: "",
          revision: "",
          est_hours: "",
          est_cost: "",
          billable: false,
          bill_amount: "",
          billed: false,
          status: "open",
          assignee_user_id: ctx.userId,
        }}
      />
    </>
  );
}
