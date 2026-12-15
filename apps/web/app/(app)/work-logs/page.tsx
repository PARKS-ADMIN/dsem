import { addDays } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { WorkLogTable, type GroupBy } from "@/components/worklogs/work-log-table";
import { Input, PageHeader, buttonClass, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { getLogRefs } from "@/lib/data/refs";
import { getEntryOptions, getWorkLogs } from "@/lib/data/worklogs";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.workLogs") };
export const instant = false;

/** S43 작업일보 관리 (사무) */
export default async function WorkLogsPage({ searchParams }: PageProps<"/work-logs">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const sp = await searchParams;
  const today = kstToday();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const groupBy: GroupBy = sp.view === "equipment" || sp.view === "mold" ? sp.view : "worker";
  const edit = canEdit(ctx.role);
  const [rows, refs, entry] = await Promise.all([
    getWorkLogs(ctx.company.id, { from: date, to: date }, ctx.company.work_end.slice(0, 5)),
    getLogRefs(ctx.company.id),
    edit ? getEntryOptions(ctx.company.id) : Promise.resolve(null),
  ]);
  const href = (d: string, v: GroupBy = groupBy) => `/work-logs?date=${d}${v !== "worker" ? `&view=${v}` : ""}`;

  return (
    <>
      <PageHeader title={t("nav.workLogs")} description={t("workLogs.description")} />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <form className="flex items-end gap-2">
          {groupBy !== "worker" && <input type="hidden" name="view" value={groupBy} />}
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-slate-600">{t("workLogs.date")}</span>
            <Input type="date" name="date" defaultValue={date} className="w-44" />
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            {t("common.view")}
          </button>
        </form>
        <Link href={href(addDays(today, -1))} className={buttonClass("ghost")}>
          {t("workLogs.yesterday")}
        </Link>
        <Link href={href(today)} className={buttonClass("ghost")}>
          {t("dispatch.today")}
        </Link>
        <div className="ml-auto inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={t("common.view")}>
          {(["worker", "equipment", "mold"] as const).map((v) => (
            <Link
              key={v}
              href={href(date, v)}
              aria-current={groupBy === v ? "page" : undefined}
              className={cx("inline-flex min-h-11 items-center px-3 text-[15px] font-semibold", groupBy === v ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50")}
            >
              {t(`workLogs.views.${v}`)}
            </Link>
          ))}
        </div>
      </div>
      <WorkLogTable
        key={date}
        rows={rows}
        date={date}
        groupBy={groupBy}
        editable={edit}
        workers={refs.workers}
        equipment={refs.equipment}
        defectTypes={refs.defectTypes}
        entry={entry}
        exportHref={`/work-logs/export?date=${date}`}
        printHref={`/work-logs/print?date=${date}`}
      />
    </>
  );
}
