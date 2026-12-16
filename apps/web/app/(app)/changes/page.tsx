import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { ChangeTable } from "@/components/changes/change-table";
import { Alert, Input, PageHeader, Select, buttonClass, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { changeQuery, readChangeFilters } from "@/lib/changes-filters";
import { getChangeStats, listChanges } from "@/lib/data/changes";
import { kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";
import { CHANGE_STATUSES, CHANGE_TYPES } from "@/lib/types";

export const metadata: Metadata = { title: t("changes.title") };
export const instant = false;

/** S60 변경이력 목록 */
export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readChangeFilters(await searchParams);
  const today = kstToday();
  const [stats, rows] = await Promise.all([getChangeStats(ctx.company.id, today), listChanges(ctx.company.id, f)]);
  const filtered = Boolean(f.type || f.status || f.q || f.from || f.to || f.billable);
  const top = (list: { name: string; count: number }[]) =>
    list.length === 0 ? <span className="text-slate-400">{t("common.none")}</span> : list.map((x) => `${x.name} ${x.count}`).join(" · ");

  return (
    <>
      <PageHeader
        title={t("changes.title")}
        description={t("changes.description")}
        actions={
          <>
            <a href={`/changes/export${changeQuery(f)}`} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
            {canEdit(ctx.role) && (
              <Link href="/changes/new" className={buttonClass("primary")}>
                {t("changes.new")}
              </Link>
            )}
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi id="ch-kpi-month" label={t("changes.kpiMonth")}>
          <span className="num">{t("common.count", { n: stats.monthCount })}</span>
        </Kpi>
        <Kpi id="ch-kpi-process" label={t("changes.kpiProcess")}>
          <span className="text-[15px]">{top(stats.topProcesses)}</span>
        </Kpi>
        <Kpi id="ch-kpi-reason" label={t("changes.kpiReason")}>
          <span className="text-[15px]">{top(stats.topReasons)}</span>
        </Kpi>
        <Link
          href={`/changes${changeQuery({}, { bill: "unbilled" })}`}
          data-testid="ch-kpi-unbilled"
          className={cx(
            "rounded-xl border bg-white p-3 shadow-sm hover:border-brand-500",
            stats.unbilled > 0 ? "border-red-200" : "border-slate-200",
          )}
        >
          <p className="text-sm text-slate-500">{t("changes.kpiUnbilled")}</p>
          <p className={cx("mt-1 text-xl font-bold num", stats.unbilled > 0 ? "text-bad" : "text-slate-900")}>{won(stats.unbilled)}</p>
          <p className="text-xs text-slate-500">{t("changes.kpiUnbilledCount", { n: stats.unbilledCount })}</p>
        </Link>
      </div>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <Select name="type" defaultValue={f.type ?? ""} aria-label={t("changes.type")} className="max-w-40">
          <option value="">{t("changes.allTypes")}</option>
          {CHANGE_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`enums.changeType.${x}`)}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={f.status ?? ""} aria-label={t("changes.status")} className="max-w-36">
          <option value="">{t("changes.allStatuses")}</option>
          {CHANGE_STATUSES.map((x) => (
            <option key={x} value={x}>
              {t(`enums.changeStatus.${x}`)}
            </option>
          ))}
        </Select>
        <Select name="bill" defaultValue={f.billable ?? ""} aria-label={t("changes.billColumn")} className="max-w-40">
          <option value="">{t("changes.billAll")}</option>
          <option value="billable">{t("changes.billBillable")}</option>
          <option value="unbilled">{t("changes.billUnbilled")}</option>
        </Select>
        <Input name="q" defaultValue={f.q ?? ""} placeholder={t("changes.search")} aria-label={t("changes.search")} className="max-w-60" />
        <label className="flex items-center gap-1 text-sm text-slate-600">
          <Input type="date" name="from" defaultValue={f.from ?? ""} aria-label={t("changes.from")} className="w-40" />~
          <Input type="date" name="to" defaultValue={f.to ?? ""} aria-label={t("changes.to")} className="w-40" />
        </label>
        <button type="submit" className={buttonClass("primary")}>
          {t("common.filter")}
        </button>
        {filtered && (
          <Link href="/changes" className={buttonClass("ghost")}>
            {t("common.reset")}
          </Link>
        )}
      </form>

      {rows.length === 0 ? <Alert>{filtered ? t("changes.emptyFiltered") : t("changes.empty")}</Alert> : <ChangeTable rows={rows} today={today} />}
    </>
  );
}

function Kpi({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-testid={id}>
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 text-xl font-bold">{children}</div>
    </div>
  );
}
