import { dDayLabel, daysBetween } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { LayoutGrid, Table2 } from "lucide-react";
import { MoldKanban } from "@/components/molds/kanban";
import { DueBadge, MoldStatusBadge, ProgressBar, SignalDot } from "@/components/status";
import { Alert, Input, PageHeader, Select, buttonClass, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { listMolds } from "@/lib/data/molds";
import { getPartners } from "@/lib/data/partners";
import { readMoldFilters } from "@/lib/filters";
import { refreshStaleMetrics } from "@/lib/metrics";
import { kstToday, shortDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { MOLD_STATUSES } from "@/lib/types";

export const metadata: Metadata = { title: t("molds.title") };
export const instant = false;

/** S30 금형 목록 (표 / 칸반) */
export default async function MoldsPage({ searchParams }: PageProps<"/molds">) {
  const ctx = await requireMember();
  const sp = await searchParams;
  const f = readMoldFilters(sp);
  const today = kstToday();
  await refreshStaleMetrics(ctx.company.id);
  const office = ctx.role !== "worker";
  const [molds, customers] = await Promise.all([
    listMolds(ctx.company.id, f, today),
    office ? getPartners(ctx.company.id, { customersOnly: true }) : Promise.resolve([]),
  ]);
  const edit = canEdit(ctx.role);
  const filtered = Boolean(f.status || f.customer || f.q || f.late || f.soon || f.cancelled || f.dueFrom || f.dueTo || f.signal);

  const base = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "view") base.set(k, v);
  const viewHref = (view: "table" | "kanban") => {
    const q = new URLSearchParams(base);
    if (view === "kanban") q.set("view", "kanban");
    const s = q.toString();
    return s ? `/molds?${s}` : "/molds";
  };

  return (
    <>
      <PageHeader
        title={t("molds.title")}
        description={t("molds.description")}
        actions={
          <>
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={t("common.view")}>
              {(["table", "kanban"] as const).map((v) => (
                <Link
                  key={v}
                  href={viewHref(v)}
                  aria-current={f.view === v ? "page" : undefined}
                  className={cx(
                    "inline-flex min-h-11 items-center gap-1.5 px-3 text-[15px] font-semibold",
                    f.view === v ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50",
                  )}
                >
                  {v === "table" ? <Table2 className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
                  {t(`molds.${v}`)}
                </Link>
              ))}
            </div>
            {edit && (
              <Link href="/molds/new" className={buttonClass("primary")}>
                {t("molds.new")}
              </Link>
            )}
          </>
        }
      />

      <form className="mb-4 grid items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-[160px_200px_minmax(160px,1fr)_auto_auto_auto_auto_auto]" method="get">
        {f.view === "kanban" && <input type="hidden" name="view" value="kanban" />}
        <Select name="status" defaultValue={f.status ?? ""} aria-label={t("molds.filterStatus")}>
          <option value="">
            {t("molds.filterStatus")}: {t("common.all")}
          </option>
          {[...MOLD_STATUSES, "cancelled" as const].map((s) => (
            <option key={s} value={s}>
              {t(`enums.moldStatus.${s}`)}
            </option>
          ))}
        </Select>
        {office && (
          <Select name="customer" defaultValue={f.customer ?? ""} aria-label={t("molds.customer")}>
            <option value="">
              {t("molds.customer")}: {t("common.all")}
            </option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        <Input name="q" defaultValue={f.q ?? ""} placeholder={t("molds.filterText")} aria-label={t("molds.filterText")} />
        <Check name="late" on={f.late} label={t("molds.filterOnlyLate")} />
        <Check name="soon" on={f.soon} label={t("molds.filterDueSoon")} />
        <Check name="cancelled" on={f.cancelled} label={t("molds.includeCancelled")} />
        {f.dueFrom && <input type="hidden" name="due_from" value={f.dueFrom} />}
        {f.dueTo && <input type="hidden" name="due_to" value={f.dueTo} />}
        {f.signal && <input type="hidden" name="signal" value={f.signal} />}
        {(f.dueFrom || f.dueTo || f.signal) && (
          <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700" data-testid="molds-extra-filter">
            {[f.dueFrom || f.dueTo ? `${t("molds.dueDate")} ${f.dueFrom ?? ""}~${f.dueTo ?? ""}` : null, f.signal ? t(`enums.signal.${f.signal}`) : null].filter(Boolean).join(" · ")}
          </span>
        )}
        <button type="submit" className={buttonClass("primary")}>
          {t("common.filter")}
        </button>
        {filtered && (
          <Link href={f.view === "kanban" ? "/molds?view=kanban" : "/molds"} className={buttonClass("ghost")}>
            {t("common.reset")}
          </Link>
        )}
      </form>

      {molds.length === 0 ? (
        <Alert tone="info">{filtered ? t("molds.empty") : t("molds.emptyFirst")}</Alert>
      ) : f.view === "kanban" ? (
        <MoldKanban molds={molds} editable={edit} today={today} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[1100px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">{t("molds.signal")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.moldNo")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.customer")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.project")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.name")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.op")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.dieType")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.manager")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.dueDate")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.expected")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.progress")}</th>
                <th className="px-3 py-2.5 font-semibold">{t("molds.status")}</th>
              </tr>
            </thead>
            <tbody>
              {molds.map((m) => {
                const open = !["done", "delivered", "cancelled"].includes(m.status);
                return (
                  <tr key={m.id} className="border-t border-slate-100 hover:bg-brand-50/50">
                    <td className="px-3 py-2.5">
                      <SignalDot signal={m.signal} />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-sm">
                      <Link href={`/molds/${m.id}`} className="font-semibold text-brand-700 hover:underline">
                        {m.mold_no}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">{m.order?.customer ?? "–"}</td>
                    <td className="px-3 py-2.5">{m.order?.project_name ?? "–"}</td>
                    <td className="px-3 py-2.5">
                      <Link href={`/molds/${m.id}`} className="hover:underline">
                        {m.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-sm">{m.op_no ?? "–"}</td>
                    <td className="px-3 py-2.5">{t(`enums.dieType.${m.die_type}`)}</td>
                    <td className="px-3 py-2.5">{m.managerName ?? "–"}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap num">
                      {shortDate(m.due_date)}{" "}
                      {open && m.due_date && <DueBadge days={daysBetween(today, m.due_date)} label={dDayLabel(today, m.due_date)} />}
                    </td>
                    <td className="px-3 py-2.5 num">{shortDate(m.expected_finish)}</td>
                    <td className="px-3 py-2.5">
                      <ProgressBar value={m.progress_pct} />
                    </td>
                    <td className="px-3 py-2.5">
                      <MoldStatusBadge status={m.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
              <tr>
                <td colSpan={12} className="px-3 py-2.5 text-slate-600">
                  {t("common.total")} · {t("common.count", { n: molds.length })} · {t("molds.progressNote")}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}

function Check({ name, on, label }: { name: string; on?: boolean; label: string }) {
  return (
    <label className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-[15px] text-slate-700">
      <input type="checkbox" name={name} value="1" defaultChecked={on} className="h-5 w-5 accent-brand-600" />
      {label}
    </label>
  );
}
