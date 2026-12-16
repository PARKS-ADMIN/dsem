import { costRatioTone, forecastOver, type MoldCost } from "@mes/core";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import { won } from "@/lib/format";
import { t } from "@/lib/i18n";

/** 원가 항목 색 (고정 순서: 재료·외주·내부·기타) */
export const CATEGORY_COLORS = { material: "#257de0", outsourcing: "#f47230", internal: "#00b894", other: "#f2a600" } as const;

export const pct = (r: number | null) => (r == null ? "–" : `${(Math.round(r * 1000) / 10).toLocaleString("ko-KR")}%`);

/** 원가율 표시: 90% 이상 빨강 '위험', 80~90% 노랑 '주의' (색만으로 구분하지 않게 글자도) */
export function RatioText({ ratio }: { ratio: number | null }) {
  const tone = costRatioTone(ratio);
  return (
    <span className={cx("num", tone === "bad" && "font-semibold text-bad", tone === "warn" && "font-semibold text-amber-700")} data-ratio={tone ?? "ok"}>
      {pct(ratio)}
      {tone && <span className="ml-1 text-xs">{t(`costs.tone.${tone}`)}</span>}
    </span>
  );
}

/** S71 위 4칸: 수주금액 / 현재 원가 / 예상 최종원가 / 예상 손익(원가율) */
export function CostSummary({ cost, detailHref }: { cost: MoldCost; detailHref?: string }) {
  const over = forecastOver(cost);
  const expectedProfit = cost.contract - cost.forecast;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Box label={t("costs.contract")} testId="cost-contract">
        <span className="num">{won(cost.contract)}</span>
      </Box>
      <Box label={t("costs.total")} testId="cost-total">
        <span className="num">{won(cost.total)}</span>{" "}
        <span className="text-sm font-normal">
          <RatioText ratio={cost.ratio} />
        </span>
      </Box>
      <Box label={t("costs.forecast")} testId="cost-forecast">
        <span className={cx("num", over && "text-bad")} data-over={over ? "1" : "0"}>
          {won(cost.forecast)}
        </span>
        {over && <span className="ml-1 text-xs font-semibold text-bad">{t("costs.overContract")}</span>}
      </Box>
      <Box label={t("costs.expectedProfit")} testId="cost-profit">
        <span className={cx("num", expectedProfit < 0 && "text-bad")}>{won(expectedProfit)}</span>
        <span className="ml-1 text-sm font-normal text-slate-500">({pct(cost.contract > 0 ? cost.forecast / cost.contract : null)})</span>
      </Box>
      {detailHref && (
        <p className="text-sm sm:col-span-2 lg:col-span-4">
          <Link href={detailHref} className="font-semibold text-brand-700 hover:underline">
            {t("costs.openDetail")} →
          </Link>
        </p>
      )}
    </div>
  );
}

function Box({ label, children, testId }: { label: string; children: ReactNode; testId: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-testid={testId}>
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 text-xl font-bold">{children}</div>
    </div>
  );
}

/** 원가 구성 막대 (한 줄 누적 막대 + 범례·금액) */
export function CompositionBar({ cost, hrefFor }: { cost: MoldCost; hrefFor: (k: keyof typeof CATEGORY_COLORS) => string }) {
  const parts = (Object.keys(CATEGORY_COLORS) as (keyof typeof CATEGORY_COLORS)[]).map((k) => ({ k, v: Math.max(cost[k], 0) }));
  const sum = parts.reduce((s, p) => s + p.v, 0);
  return (
    <div>
      {sum > 0 ? (
        <div className="flex h-6 w-full gap-[2px] overflow-hidden rounded" role="img" aria-label={t("costs.composition")}>
          {parts
            .filter((p) => p.v > 0)
            .map((p) => (
              <Link
                key={p.k}
                href={hrefFor(p.k)}
                title={`${t(`costs.cat.${p.k}`)} ${won(p.v)} (${pct(p.v / sum)})`}
                style={{ width: `${(p.v / sum) * 100}%`, background: CATEGORY_COLORS[p.k] }}
                className="h-full first:rounded-l last:rounded-r hover:opacity-80"
              />
            ))}
        </div>
      ) : (
        <p className="text-slate-500">{t("costs.noCostYet")}</p>
      )}
      <ul className="mt-3 grid gap-2 text-[15px] sm:grid-cols-4">
        {parts.map((p) => (
          <li key={p.k} className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: CATEGORY_COLORS[p.k] }} aria-hidden />
            <Link href={hrefFor(p.k)} className="hover:underline" data-testid={`cost-cat-${p.k}`}>
              {t(`costs.cat.${p.k}`)} <span className="font-semibold num">{won(cost[p.k])}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 공정별 계획원가 vs 실적원가 (가로 막대 두 줄씩) */
export function ProcessBars({ rows }: { rows: MoldCost["byProcess"] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.planned, r.actual]));
  if (rows.length === 0) return <p className="text-slate-500">{t("costs.noProcess")}</p>;
  return (
    <div>
      <ul className="mb-3 flex gap-4 text-sm text-slate-600">
        <li className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: "#84b9f3" }} aria-hidden /> {t("costs.planned")}
        </li>
        <li className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: CATEGORY_COLORS.outsourcing }} aria-hidden /> {t("costs.actual")}
        </li>
      </ul>
      <table className="w-full text-[15px]" data-testid="process-bars">
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-slate-100 first:border-0">
              <td className="w-28 py-1.5 pr-2 align-middle font-semibold">{r.name}</td>
              <td className="py-1.5">
                <div className="space-y-[2px]">
                  <div className="h-3 rounded-r" style={{ width: `${(r.planned / max) * 100}%`, background: "#84b9f3", minWidth: r.planned > 0 ? 2 : 0 }} title={`${t("costs.planned")} ${won(r.planned)}`} />
                  <div className="h-3 rounded-r" style={{ width: `${(r.actual / max) * 100}%`, background: CATEGORY_COLORS.outsourcing, minWidth: r.actual > 0 ? 2 : 0 }} title={`${t("costs.actual")} ${won(r.actual)}`} />
                </div>
              </td>
              <td className="w-48 py-1.5 pl-3 text-right text-sm num">
                {won(r.planned)} / <span className={cx(r.actual > r.planned && "font-semibold text-bad")}>{won(r.actual)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
