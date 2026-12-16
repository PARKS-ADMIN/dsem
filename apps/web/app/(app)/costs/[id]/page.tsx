import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AdjustmentForm } from "@/components/costs/adjustment-form";
import { CompositionBar, CostSummary, ProcessBars } from "@/components/costs/cost-parts";
import { PoStatusBadge } from "@/components/procurement/po-status";
import { Button, Card, CardTitle, PageHeader, cx } from "@/components/ui";
import { deleteCostAdjustment } from "@/lib/actions/costs";
import { canEdit, requireMember } from "@/lib/auth";
import { getCostDetail, type CostPoLine } from "@/lib/data/costs";
import { hoursText, kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("costs.detailTitle") };
export const instant = false;

type Tab = "material" | "outsourcing" | "internal" | "other";
const TABS: Tab[] = ["material", "outsourcing", "internal", "other"];
const fmtQty = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

/** S71 금형 원가 상세 — 위 4칸, 구성·공정별 막대, 근거 탭(발주 품목·작업일보·기타 비용) */
export default async function CostDetailPage({ params, searchParams }: PageProps<"/costs/[id]">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const { id } = await params;
  const sp = await searchParams;
  const today = kstToday();
  const d = await getCostDetail(ctx.company.id, id, today);
  if (!d) notFound();
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "material";
  const edit = canEdit(ctx.role);
  const href = (k: Tab) => `/costs/${d.moldId}?tab=${k}#evidence`;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/costs" className="text-brand-700 hover:underline">
          ← {t("costs.title")}
        </Link>
        {" · "}
        <Link href={`/molds/${d.moldId}`} className="text-brand-700 hover:underline">
          {t("costs.mold")} {d.moldNo}
        </Link>
      </p>
      <PageHeader title={`${d.moldNo} · ${d.moldName}`} description={[d.customer, t(`enums.moldStatus.${d.status}`)].filter(Boolean).join(" · ")} />

      <div className="mb-4">
        <CostSummary cost={d.cost} />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("costs.composition")}</CardTitle>
          <CompositionBar cost={d.cost} hrefFor={href} />
          <p className="mt-3 text-sm text-slate-600">
            {t("costs.plannedLine", { planned: won(d.cost.planned) })}
          </p>
        </Card>
        <Card>
          <CardTitle>{t("costs.byProcess")}</CardTitle>
          <ProcessBars rows={d.cost.byProcess} />
        </Card>
      </div>

      <Card>
        <nav id="evidence" role="tablist" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
          {TABS.map((k) => (
            <Link
              key={k}
              role="tab"
              aria-selected={tab === k}
              href={href(k)}
              className={cx(
                "-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-4 text-[15px] font-semibold",
                tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900",
              )}
            >
              {t(`costs.tabs.${k}`)} <span className="text-sm font-normal num">{won(d.cost[k])}</span>
            </Link>
          ))}
        </nav>

        {(tab === "material" || tab === "outsourcing") && (
          <PoLines lines={d[tab]} adj={d.adjBy[tab]} total={d.cost[tab]} label={t(`costs.cat.${tab}`)} />
        )}

        {tab === "internal" && (
          <Evidence
            empty={d.internal.length === 0}
            head={[t("costs.date"), t("costs.worker"), t("costs.process"), t("costs.equipment"), t("costs.hours"), t("costs.appliedRate"), t("costs.amount")]}
            foot={
              <Foot
                parts={[
                  [t("costs.logSum"), d.internal.reduce((s, l) => s + l.amount, 0)],
                  [t("costs.adjSum"), d.adjBy.internal],
                ]}
                total={d.cost.internal}
                label={t("costs.cat.internal")}
              />
            }
          >
            {d.internal.map((l) => (
              <tr key={l.id} className="border-t border-slate-100" data-testid="evidence-row">
                <td className="px-3 py-2 num">{l.date}</td>
                <td className="px-3 py-2">{l.worker}</td>
                <td className="px-3 py-2">{l.process}</td>
                <td className="px-3 py-2">{l.equipment ?? "–"}</td>
                <td className="px-3 py-2 text-right num">{t("changes.hours", { n: hoursText(l.minutes) })}</td>
                <td className={cx("px-3 py-2 text-right num", l.rate === 0 && "text-bad")}>{l.rate === 0 ? t("costs.noRate") : won(l.rate)}</td>
                <td className="px-3 py-2 text-right num">{won(l.amount)}</td>
              </tr>
            ))}
          </Evidence>
        )}

        {tab === "other" && (
          <div className="space-y-4">
            {edit && <AdjustmentForm moldId={d.moldId} today={today} />}
            <Evidence
              empty={d.adjustments.length === 0}
              head={[t("costs.date"), t("costs.category"), t("costs.memo"), t("costs.amount"), ""]}
              foot={
                <Foot parts={[]} total={d.adjustments.reduce((s, a) => s + a.amount, 0)} label={t("costs.adjAll")} />
              }
            >
              {d.adjustments.map((a) => (
                <tr key={a.id} className="border-t border-slate-100" data-testid="evidence-row">
                  <td className="px-3 py-2 num">{a.cost_date}</td>
                  <td className="px-3 py-2">{t(`costs.cat.${a.category}`)}</td>
                  <td className="px-3 py-2">{a.memo}</td>
                  <td className="px-3 py-2 text-right num">{won(a.amount)}</td>
                  <td className="px-3 py-2 text-right">
                    {edit && (
                      <form action={deleteCostAdjustment}>
                        <input type="hidden" name="id" value={a.id} />
                        <Button type="submit" variant="ghost" aria-label={`${t("common.delete")} ${a.memo}`}>
                          {t("common.delete")}
                        </Button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </Evidence>
            <p className="text-[13px] text-slate-500">{t("costs.adjNote")}</p>
          </div>
        )}
      </Card>
    </>
  );
}

function PoLines({ lines, adj, total, label }: { lines: CostPoLine[]; adj: number; total: number; label: string }) {
  return (
    <Evidence
      empty={lines.length === 0}
      head={[t("costs.poNo"), t("costs.supplier"), t("costs.item"), t("costs.qty"), t("costs.amount"), t("costs.poStatus")]}
      foot={
        <Foot
          parts={[
            [t("costs.poSum"), lines.reduce((s, l) => s + (l.counted ? l.amount : 0), 0)],
            [t("costs.adjSum"), adj],
          ]}
          total={total}
          label={label}
        />
      }
    >
      {lines.map((l, i) => (
        <tr key={`${l.poId}-${i}`} className={cx("border-t border-slate-100", !l.counted && "text-slate-400")} data-testid="evidence-row" data-counted={l.counted ? "1" : "0"}>
          <td className="px-3 py-2">
            <Link href={`/procurement/${l.poId}`} className="font-semibold text-brand-700 hover:underline">
              {l.poNo}
            </Link>
          </td>
          <td className="px-3 py-2">{l.supplier}</td>
          <td className="px-3 py-2">{l.description}</td>
          <td className="px-3 py-2 text-right num">{fmtQty(l.qty)}</td>
          <td className={cx("px-3 py-2 text-right num", !l.counted && "line-through")}>{won(l.amount)}</td>
          <td className="px-3 py-2">
            <PoStatusBadge status={l.status} />
            {!l.counted && <span className="ml-1 text-xs">{t("costs.notCounted")}</span>}
          </td>
        </tr>
      ))}
    </Evidence>
  );
}

function Evidence({ head, children, foot, empty }: { head: string[]; children: ReactNode; foot: ReactNode; empty: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[760px] text-[15px]" data-testid="evidence">
        <thead className="bg-slate-50 text-left text-sm text-slate-600">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr>
              <td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">
                {t("costs.noEvidence")}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
          <tr>
            <td colSpan={head.length} className="px-3 py-2">
              {foot}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** 근거 합계 = 원가 칸 금액 (발주 합 + 기타 비용 = 재료비 처럼) */
function Foot({ parts, total, label }: { parts: [string, number][]; total: number; label: string }) {
  return (
    <p className="flex flex-wrap justify-end gap-x-2 text-right" data-testid="evidence-total">
      {parts
        .filter(([, v], i) => i === 0 || v !== 0)
        .map(([k, v], i) => (
          <span key={k}>
            {i > 0 && "+ "}
            {k} <span className="num">{won(v)}</span>
          </span>
        ))}
      {parts.length > 0 && <span>=</span>}
      <span className="font-bold">
        {label} <span className="num" data-testid="evidence-sum">{won(total)}</span>
      </span>
    </p>
  );
}
