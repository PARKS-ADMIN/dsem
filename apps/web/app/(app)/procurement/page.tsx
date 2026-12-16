import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PoTable } from "@/components/procurement/po-table";
import { Alert, Input, PageHeader, buttonClass, cx } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { listPurchaseOrders, notifyOverduePurchaseOrders } from "@/lib/data/procurement";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { readPoFilters } from "@/lib/procurement-filters";

export const metadata: Metadata = { title: t("procurement.title") };
export const instant = false;

/** S52 발주 목록 */
export default async function ProcurementPage({ searchParams }: PageProps<"/procurement">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readPoFilters(await searchParams);
  const today = kstToday();
  await notifyOverduePurchaseOrders(ctx.company.id);
  const rows = await listPurchaseOrders(ctx.company.id, f);
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { tab: f.tab === "outsourcing" ? "outsourcing" : undefined, all: f.open ? undefined : "1", q: f.q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return (
    <>
      <PageHeader
        title={t("procurement.title")}
        description={t("procurement.description")}
        actions={
          <>
            <a href={`/procurement/export${qs({})}`} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
            {canEdit(ctx.role) && (
              <Link href={f.tab === "outsourcing" ? "/procurement/new?type=outsourcing" : "/procurement/new"} className={buttonClass("primary")}>
                {t("procurement.new")}
              </Link>
            )}
          </>
        }
      />

      <nav role="tablist" className="mb-3 flex gap-1 border-b border-slate-200">
        {(["material", "outsourcing"] as const).map((k) => (
          <Link
            key={k}
            role="tab"
            aria-selected={f.tab === k}
            href={`/procurement${qs({ tab: k === "outsourcing" ? "outsourcing" : undefined })}`}
            className={cx(
              "-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-[15px] font-semibold",
              f.tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900",
            )}
          >
            {t(`procurement.tabs.${k}`)}
          </Link>
        ))}
      </nav>

      <form method="get" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
        {f.tab === "outsourcing" && <input type="hidden" name="tab" value="outsourcing" />}
        <Input name="q" defaultValue={f.q ?? ""} placeholder={t("procurement.search")} aria-label={t("procurement.search")} className="max-w-72" />
        <label className="flex items-center gap-2 text-[15px]">
          <input type="checkbox" name="all" value="1" defaultChecked={!f.open} className="h-5 w-5" />
          {t("procurement.showAll")}
        </label>
        <button type="submit" className={buttonClass("primary")}>
          {t("common.filter")}
        </button>
      </form>

      {rows.length === 0 ? <Alert>{f.open && !f.q ? t("procurement.emptyOpen") : t("procurement.empty")}</Alert> : <PoTable rows={rows} today={today} />}
    </>
  );
}
