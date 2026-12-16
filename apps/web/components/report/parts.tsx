import { signedPct } from "@mes/core";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import type { Compare, Report } from "@/lib/data/report";
import { won } from "@/lib/format";
import { t } from "@/lib/i18n";
import { prevLabel } from "@/lib/report-summary";
import { CHANGE_TYPES } from "@/lib/types";

/** 차트 색: 분류 색은 정해진 순서(1 파랑, 2 주황, 3 청록, 4 노랑, 5 분홍). 손익은 이익 파랑 / 손실 빨강 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
const LOSS = "#ec4647";

const pct1 = (r: number | null) => (r == null ? "–" : `${(Math.round(r * 1000) / 10).toLocaleString("ko-KR")}%`);
const md = (m: string) => `${+m.slice(5, 7)}월`;

/** 클릭하면 근거 화면 — 인쇄(PDF)에서는 그냥 상자 */
function Box({ href, children, className, testId }: { href?: string; children: ReactNode; className?: string; testId?: string }) {
  const cls = cx("block rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:rounded-md print:p-2 print:shadow-none", href && "hover:border-brand-300", className);
  return href ? (
    <Link href={href} className={cls} data-testid={testId}>
      {children}
    </Link>
  ) : (
    <div className={cls} data-testid={testId}>
      {children}
    </div>
  );
}

function Delta({ label, r, inverse }: { label: string; r: number | null; inverse?: boolean }) {
  const s = signedPct(r);
  if (!s) return <span className="text-slate-400">{t("report.noCompare", { label })}</span>;
  const good = inverse ? r! < 0 : r! > 0;
  return (
    <span className={cx(r === 0 ? "text-slate-500" : good ? "text-ok" : "text-bad")}>
      {label} {s}
    </span>
  );
}

function Kpi({ label, value, sub, cmp, kind, href, testId, inverse, tone }: { label: string; value: string; sub?: string; cmp?: Compare; kind: Report["kind"]; href?: string; testId: string; inverse?: boolean; tone?: "bad" | "warn" }) {
  return (
    <Box href={href} testId={testId}>
      <p className="text-sm text-slate-500 print:text-[11px]">{label}</p>
      <p className={cx("mt-1 text-2xl font-bold num print:text-lg", tone === "bad" && "text-bad", tone === "warn" && "text-amber-700")} data-testid="kpi-value">
        {value}
      </p>
      {cmp ? (
        <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold print:text-[10px]" data-testid="kpi-compare">
          <Delta label={prevLabel(kind)} r={cmp.vsPrev} inverse={inverse} />
          <Delta label={t("report.prev.yoy")} r={cmp.vsYoy} inverse={inverse} />
        </p>
      ) : (
        <p className="mt-1 text-xs text-slate-500 print:text-[10px]">{sub ?? t("report.nowBasis")}</p>
      )}
      {cmp && sub && <p className="mt-0.5 text-xs text-slate-500 print:text-[10px]">{sub}</p>}
    </Box>
  );
}

/** KPI 8개 (PRD F9-1) — 누르면 근거 화면 */
export function KpiGrid({ r, links }: { r: Report; links: boolean }) {
  const k = r.kpi;
  const { from, to } = r.period;
  const L = (h: string) => (links ? h : undefined);
  const ratioTone = k.costRatio.cur == null ? undefined : k.costRatio.cur >= 0.9 ? "bad" : k.costRatio.cur >= 0.8 ? "warn" : undefined;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:gap-2" data-testid="kpis">
      <Kpi testId="kpi-sales" label={t("report.kpi.sales")} value={won(k.sales.cur)} cmp={k.sales} kind={r.kind} href={L(`/sales?tab=ledger&from=${from}&to=${to}`)} />
      <Kpi testId="kpi-orders" label={t("report.kpi.orders")} value={won(k.orders.cur)} cmp={k.orders} kind={r.kind} href={L(`/orders?status=all&from=${from}&to=${to}`)} />
      <Kpi testId="kpi-backlog" label={t("report.kpi.backlog")} value={won(k.backlog)} kind={r.kind} href={L("/sales?tab=backlog")} />
      <Kpi testId="kpi-receivable" label={t("report.kpi.receivable")} value={won(k.receivable)} kind={r.kind} href={L("/sales?tab=receivables")} tone={r.warnings.overdue.length > 0 ? "warn" : undefined} />
      <Kpi
        testId="kpi-molds"
        label={t("report.kpi.molds")}
        value={`${k.inProgress} / ${k.late.length}`}
        sub={t("report.kpi.moldsSub")}
        kind={r.kind}
        href={L("/molds?late=1")}
        tone={k.late.length > 0 ? "bad" : undefined}
      />
      <Kpi
        testId="kpi-delivery"
        label={t("report.kpi.delivery")}
        value={pct1(k.delivery.cur)}
        cmp={k.delivery}
        sub={t("report.kpi.deliverySub", { on: k.delivery.onTime, n: k.delivery.total })}
        kind={r.kind}
        href={L("/molds?status=delivered")}
      />
      <Kpi testId="kpi-util" label={t("report.kpi.util")} value={k.utilization.cur == null ? "–" : `${k.utilization.cur.toLocaleString("ko-KR")}%`} cmp={k.utilization} kind={r.kind} href={L("/equipment")} />
      <Kpi
        testId="kpi-cost"
        label={t("report.kpi.costRatio")}
        value={pct1(k.costRatio.cur)}
        cmp={k.costRatio}
        sub={t("report.kpi.costSub", { n: k.costRatio.count })}
        kind={r.kind}
        href={L("/costs?status=done")}
        inverse
        tone={ratioTone}
      />
    </div>
  );
}

export function Panel({ title, href, children, testId, className }: { title: string; href?: string; children: ReactNode; testId?: string; className?: string }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:break-inside-avoid print:rounded-md print:p-2 print:shadow-none", className)} data-testid={testId}>
      <div className="mb-3 flex items-baseline justify-between gap-2 print:mb-1">
        <h2 className="text-lg font-bold print:text-sm">{title}</h2>
        {href && (
          <Link href={href} className="text-sm font-semibold text-brand-700 hover:underline print:hidden">
            {t("report.evidence")} →
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 print:text-[10px]">
      {items.map(([label, color]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}

/** 월별 매출·수주 추이 (12개월) — 같은 원 단위라 축 하나, 두 계열 묶음 막대 */
export function MonthlyChart({ r }: { r: Report }) {
  const { months, sales, orders } = r.monthly;
  const max = Math.max(1, ...sales, ...orders);
  return (
    <div data-testid="chart-monthly">
      <Legend
        items={[
          [t("report.kpi.sales"), SERIES[0]],
          [t("report.kpi.orders"), SERIES[1]],
        ]}
      />
      <div className="flex items-start gap-2">
        <span className="w-14 shrink-0 text-right text-[11px] text-slate-400 num">{(Math.round(max / 1_000_000)).toLocaleString("ko-KR")}백만</span>
        <div className="flex h-44 flex-1 items-end gap-1 border-b border-l border-slate-200 print:h-28">
          {months.map((m, i) => (
            <div key={m} className="flex h-full flex-1 items-end justify-center gap-[2px]">
              {[sales[i], orders[i]].map((v, j) => (
                <div
                  key={j}
                  className="w-full max-w-4 rounded-t-[4px] hover:opacity-75"
                  style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0, background: SERIES[j] }}
                  title={`${m} ${j === 0 ? t("report.kpi.sales") : t("report.kpi.orders")} ${won(v)}원`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="ml-16 flex gap-1 pt-1 text-[11px] text-slate-500 print:text-[9px]">
        {months.map((m) => (
          <span key={m} className={cx("flex-1 text-center", m === r.period.to.slice(0, 7) && "font-bold text-slate-800")}>
            {md(m)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 고객사별 매출 비중 (기간) */
export function CustomerChart({ r }: { r: Report }) {
  if (r.customers.length === 0) return <p className="text-sm text-slate-500">{t("report.noData")}</p>;
  const rows = r.customers.slice(0, 8);
  return (
    <div className="space-y-1.5" data-testid="chart-customers">
      {rows.map((c) => (
        <div key={c.name} className="grid grid-cols-[7rem_1fr_7.5rem] items-center gap-2 text-sm print:grid-cols-[5rem_1fr_6rem] print:text-[10px]">
          <span className="truncate font-semibold">{c.name}</span>
          <div className="h-3 rounded bg-slate-100">
            <div className="h-3 rounded-r-[4px]" style={{ width: `${c.share * 100}%`, background: SERIES[0] }} title={`${won(c.supply)}원`} />
          </div>
          <span className="text-right num">
            {won(c.supply)} <span className="text-slate-500">({Math.round(c.share * 1000) / 10}%)</span>
          </span>
        </div>
      ))}
      {r.customers.length > rows.length && <p className="text-xs text-slate-500">{t("report.moreCustomers", { n: r.customers.length - rows.length })}</p>}
    </div>
  );
}

/** 금형별 예상 손익 상위 5 · 하위 5 — 0 을 가운데 두고 이익은 오른쪽(파랑), 손실은 왼쪽(빨강) */
export function ProfitChart({ r, links }: { r: Report; links: boolean }) {
  const all = [...r.profit.top, ...r.profit.bottom];
  if (all.length === 0) return <p className="text-sm text-slate-500">{t("report.noData")}</p>;
  const max = Math.max(1, ...all.map((x) => Math.abs(x.profit)));
  const row = (x: (typeof all)[number]) => {
    const w = (Math.abs(x.profit) / max) * 50;
    const label = (
      <span className="truncate font-mono text-xs font-semibold" title={x.moldName}>
        {x.moldNo}
      </span>
    );
    return (
      <div key={x.moldId} className="grid grid-cols-[7.5rem_1fr_7rem] items-center gap-2 text-sm print:text-[10px]" data-testid="profit-row">
        {links ? (
          <Link href={`/costs/${x.moldId}`} className="truncate text-brand-700 hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
        <div className="relative h-3">
          <div className="absolute inset-y-[-3px] left-1/2 w-px bg-slate-300" />
          <div
            className={cx("absolute top-0 h-3", x.profit >= 0 ? "rounded-r-[4px]" : "rounded-l-[4px]")}
            style={{ left: x.profit >= 0 ? "50%" : `${50 - w}%`, width: `${w}%`, background: x.profit >= 0 ? SERIES[0] : LOSS }}
            title={`${won(x.profit)}원`}
          />
        </div>
        <span className={cx("text-right num", x.profit < 0 && "font-semibold text-bad")}>{won(x.profit)}</span>
      </div>
    );
  };
  return (
    <div className="space-y-3" data-testid="chart-profit">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-slate-500">{t("report.profitTop")}</p>
        {r.profit.top.map(row)}
      </div>
      {r.profit.bottom.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-500">{t("report.profitBottom")}</p>
          {r.profit.bottom.map(row)}
        </div>
      )}
    </div>
  );
}

/** 설비별 가동률 — 100% 기준선, 넘으면 '잔업 포함' */
export function UtilChart({ r, links }: { r: Report; links: boolean }) {
  const rows = r.utilization.filter((u) => u.pct != null);
  if (rows.length === 0) return <p className="text-sm text-slate-500">{t("report.noData")}</p>;
  const scale = Math.max(100, ...rows.map((u) => u.pct!));
  return (
    <div className="space-y-1.5" data-testid="chart-util">
      {rows.map((u) => {
        const name = <span className="truncate font-semibold">{u.name}</span>;
        return (
          <div key={u.id} className="grid grid-cols-[8rem_1fr_5.5rem] items-center gap-2 text-sm print:grid-cols-[6rem_1fr_4.5rem] print:text-[10px]" data-testid="util-row">
            {links ? (
              <Link href={`/equipment/${u.id}`} className="truncate hover:underline">
                {name}
              </Link>
            ) : (
              name
            )}
            <div className="relative h-3 rounded bg-slate-100">
              <div className="h-3 rounded-r-[4px]" style={{ width: `${(u.pct! / scale) * 100}%`, background: SERIES[0] }} title={`${u.pct}%`} />
              {scale > 100 && <div className="absolute inset-y-[-2px] w-px bg-slate-500" style={{ left: `${(100 / scale) * 100}%` }} />}
            </div>
            <span className="text-right num">
              {u.pct}%{u.pct! > 100 && <span className="ml-1 text-[10px] text-slate-500">{t("report.overtime")}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 변경·불량 유형 추이 (최근 6개월, 유형별 쌓은 막대) */
export function ChangeChart({ r }: { r: Report }) {
  const rows = r.changes.rows;
  const max = Math.max(1, ...rows.map((x) => x.total));
  return (
    <div data-testid="chart-changes">
      <Legend items={CHANGE_TYPES.map((k, i) => [t(`enums.changeType.${k}`), SERIES[i]] as [string, string])} />
      <div className="flex h-36 items-end gap-3 border-b border-slate-200 px-2 print:h-24">
        {rows.map((m) => (
          <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end" title={`${m.month} ${m.total}건`}>
            <span className="mb-0.5 text-[11px] text-slate-600 num">{m.total > 0 ? m.total : ""}</span>
            <div className="flex w-full max-w-10 flex-col-reverse gap-[2px]" style={{ height: `${(m.total / max) * 85}%` }}>
              {CHANGE_TYPES.map((k, i) =>
                m.counts[k] > 0 ? (
                  <div key={k} className="w-full first:rounded-b-none last:rounded-t-[4px]" style={{ flexGrow: m.counts[k], background: SERIES[i] }} title={`${t(`enums.changeType.${k}`)} ${m.counts[k]}건`} />
                ) : null,
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-3 px-2 pt-1 text-[11px] text-slate-500 print:text-[9px]">
        {rows.map((m) => (
          <span key={m.month} className="flex-1 text-center">
            {md(m.month)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 경고 박스: 원가율 100% 넘은 금형, 60일 넘은 미수금, 미청구 추가비용 */
export function Warnings({ r, links }: { r: Report; links: boolean }) {
  const w = r.warnings;
  const items: ReactNode[] = [];
  if (w.overCost.length > 0)
    items.push(
      <li key="cost">
        <b>{t("report.warn.overCost", { n: w.overCost.length })}</b>{" "}
        {w.overCost.slice(0, 6).map((m, i) => (
          <span key={m.moldId}>
            {i > 0 && ", "}
            {links ? (
              <Link href={`/costs/${m.moldId}`} className="font-mono underline">
                {m.moldNo}
              </Link>
            ) : (
              <span className="font-mono">{m.moldNo}</span>
            )}{" "}
            ({pct1(m.ratio)})
          </span>
        ))}
        {w.overCost.length > 6 && ` ${t("report.sum.more", { n: w.overCost.length - 6 })}`}
      </li>,
    );
  if (w.overdue.length > 0)
    items.push(
      <li key="overdue">
        <b>{t("report.warn.overdue", { n: w.overdue.length })}</b> {w.overdue.map((o) => t("report.warn.overdueItem", { name: o.customer, amount: won(o.amount), days: o.days })).join(", ")}
        {links && (
          <Link href="/sales?tab=receivables" className="ml-2 underline print:hidden">
            {t("report.evidence")}
          </Link>
        )}
      </li>,
    );
  if (w.unbilled.amount > 0)
    items.push(
      <li key="unbilled">
        <b>{t("report.warn.unbilled", { amount: won(w.unbilled.amount), n: w.unbilled.count })}</b>
        {links && (
          <Link href="/changes?bill=unbilled" className="ml-2 underline print:hidden">
            {t("report.evidence")}
          </Link>
        )}
      </li>,
    );
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-[15px] text-red-900 print:rounded-md print:p-2 print:text-[11px]" role="alert" data-testid="warnings">
      <p className="mb-1 font-bold">⚠ {t("report.warn.title")}</p>
      <ul className="list-disc space-y-1 pl-5">{items}</ul>
    </div>
  );
}

export function SummaryBox({ lines }: { lines: string[] }) {
  return (
    <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-[15px] leading-relaxed text-slate-800 print:rounded-md print:p-2 print:text-[11px]" data-testid="summary">
      <p className="mb-1 font-bold text-brand-700">{t("report.summary")}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
