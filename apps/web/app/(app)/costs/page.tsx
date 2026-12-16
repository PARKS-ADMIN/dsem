import { forecastOver } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { RatioText, pct } from "@/components/costs/cost-parts";
import { MoldStatusBadge } from "@/components/status";
import { Alert, Input, PageHeader, Select, buttonClass, cx } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { costQuery, readCostFilters } from "@/lib/cost-filters";
import { listCosts } from "@/lib/data/costs";
import { kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("costs.title") };
export const instant = false;

/** S70 금형 원가 목록 — 모든 금액은 원가 상세의 근거 탭으로 이어진다 */
export default async function CostsPage({ searchParams }: PageProps<"/costs">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const f = readCostFilters(await searchParams);
  const today = kstToday();
  const rows = await listCosts(ctx.company.id, f, today);
  const sum = (k: "contract" | "material" | "outsourcing" | "internal" | "other" | "total" | "forecast" | "profit" | "planned") => rows.reduce((s, r) => s + r[k], 0);
  const tot = { contract: sum("contract"), total: sum("total"), planned: sum("planned") };
  const cell = (id: string, tab: string, v: number) => (
    <Link href={`/costs/${id}?tab=${tab}`} className="hover:underline">
      {won(v)}
    </Link>
  );

  return (
    <>
      <PageHeader
        title={t("costs.title")}
        description={t("costs.description")}
        actions={
          <>
            <a href={`/costs/export${costQuery(f)}`} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
            {ctx.role !== "executive" && (
              <Link href="/settings/rates" className={buttonClass("secondary")}>
                {t("costs.ratesLink")}
              </Link>
            )}
          </>
        }
      />

      <form method="get" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <Select name="status" defaultValue={f.status} aria-label={t("costs.status")} className="max-w-36">
          <option value="open">{t("costs.statusOpen")}</option>
          <option value="done">{t("costs.statusDone")}</option>
          <option value="all">{t("costs.statusAll")}</option>
        </Select>
        <Input name="q" defaultValue={f.q ?? ""} placeholder={t("costs.search")} aria-label={t("costs.search")} className="max-w-60" />
        <label className="flex items-center gap-1 text-sm text-slate-600">
          {t("costs.orderDate")}
          <Input type="date" name="from" defaultValue={f.from ?? ""} aria-label={t("costs.from")} className="max-w-40" />~
          <Input type="date" name="to" defaultValue={f.to ?? ""} aria-label={t("costs.to")} className="max-w-40" />
        </label>
        <button type="submit" className={buttonClass("primary")}>
          {t("common.filter")}
        </button>
      </form>

      {rows.length === 0 ? (
        <Alert>{t("costs.empty")}</Alert>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full whitespace-nowrap text-sm" data-testid="cost-table">
            <thead className="bg-slate-50 text-right text-sm text-slate-600">
              <tr>
                <th className="px-2 py-2 text-left font-semibold">{t("costs.mold")}</th>
                <th className="px-2 py-2 text-left font-semibold">{t("costs.status")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.contract")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.cat.material")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.cat.outsourcing")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.cat.internal")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.cat.other")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.total")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.forecast")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.profit")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.ratio")}</th>
                <th className="px-2 py-2 font-semibold">{t("costs.vsPlan")}</th>
              </tr>
            </thead>
            <tbody className="text-right">
              {rows.map((r) => {
                const over = forecastOver(r);
                return (
                  <tr key={r.moldId} className="border-t border-slate-100 hover:bg-slate-50" data-testid="cost-row" data-mold={r.moldNo}>
                    <td className="whitespace-nowrap px-2 py-2 text-left font-semibold">
                      <Link href={`/costs/${r.moldId}`} className="text-brand-700 hover:underline">
                        {r.moldNo}
                      </Link>
                      <span className="block max-w-[11rem] whitespace-normal text-xs font-normal text-slate-500">
                        {r.moldName} · {r.customer}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-left">
                      <MoldStatusBadge status={r.status} />
                    </td>
                    <td className="px-2 py-2 num">{won(r.contract)}</td>
                    <td className="px-2 py-2 num" data-testid="cell-material">{cell(r.moldId, "material", r.material)}</td>
                    <td className="px-2 py-2 num" data-testid="cell-outsourcing">{cell(r.moldId, "outsourcing", r.outsourcing)}</td>
                    <td className="px-2 py-2 num" data-testid="cell-internal">{cell(r.moldId, "internal", r.internal)}</td>
                    <td className="px-2 py-2 num" data-testid="cell-other">{cell(r.moldId, "other", r.other)}</td>
                    <td className="px-2 py-2 font-semibold num">{won(r.total)}</td>
                    <td className={cx("px-2 py-2 num", over && "font-semibold text-bad")} data-over={over ? "1" : "0"}>
                      {won(r.forecast)}
                      {over && <span className="block text-xs">{t("costs.overContract")}</span>}
                    </td>
                    <td className={cx("px-2 py-2 num", r.profit < 0 && "text-bad")}>{won(r.profit)}</td>
                    <td className="px-2 py-2">
                      <RatioText ratio={r.ratio} />
                    </td>
                    <td className="px-2 py-2 num">{pct(r.planRatio)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-right font-semibold">
              <tr data-testid="cost-total-row">
                <td className="px-2 py-2 text-left" colSpan={2}>
                  {t("common.total")} ({t("common.count", { n: rows.length })})
                </td>
                <td className="px-2 py-2 num">{won(tot.contract)}</td>
                <td className="px-2 py-2 num">{won(sum("material"))}</td>
                <td className="px-2 py-2 num">{won(sum("outsourcing"))}</td>
                <td className="px-2 py-2 num">{won(sum("internal"))}</td>
                <td className="px-2 py-2 num">{won(sum("other"))}</td>
                <td className="px-2 py-2 num">{won(tot.total)}</td>
                <td className="px-2 py-2 num">{won(sum("forecast"))}</td>
                <td className="px-2 py-2 num">{won(sum("profit"))}</td>
                <td className="px-2 py-2">
                  <RatioText ratio={tot.contract > 0 ? tot.total / tot.contract : null} />
                </td>
                <td className="px-2 py-2 num">{pct(tot.planned > 0 ? tot.total / tot.planned : null)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
