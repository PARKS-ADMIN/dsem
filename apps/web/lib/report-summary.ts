import { shortWon, signedPct } from "@mes/core";
import type { Report } from "@/lib/data/report";
import { t } from "@/lib/i18n";

const md = (d: string | null) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "–");

/** 기간 이름: "2026년 12월", "2026년 4분기", "2026년", "2026-11-01 ~ 2026-11-15" */
export function periodLabel(r: Pick<Report, "kind" | "period">): string {
  const { from, to } = r.period;
  const y = from.slice(0, 4);
  if (r.kind === "month" || r.kind === "last_month") return t("report.label.month", { y, m: +from.slice(5, 7) });
  if (r.kind === "quarter") return t("report.label.quarter", { y, q: Math.floor((+from.slice(5, 7) - 1) / 3) + 1 });
  if (r.kind === "year") return t("report.label.year", { y });
  return `${from} ~ ${to}`;
}

/** '전월'·'전 분기'·'전년'·'직전 기간' */
export function prevLabel(kind: Report["kind"]): string {
  return t(`report.prev.${kind === "last_month" ? "month" : kind}`);
}

/**
 * 규칙 기반 요약 3~5줄 (PRD S90): 매출(전기 대비), 수주·잔고, 지연 금형 번호, 미청구 추가비용, 가동률 최저 설비
 */
export function summaryLines(r: Report): string[] {
  const out: string[] = [];
  const k = r.kpi;
  const vs = signedPct(k.sales.vsPrev);
  out.push(
    t("report.sum.sales", { period: periodLabel(r), amount: shortWon(k.sales.cur ?? 0) }) +
      (vs ? ` ${t("report.sum.vs", { label: prevLabel(r.kind), pct: vs })}` : "") +
      ".",
  );
  out.push(t("report.sum.orders", { orders: shortWon(k.orders.cur ?? 0), backlog: shortWon(k.backlog), receivable: shortWon(k.receivable) }));
  if (k.late.length === 0) out.push(t("report.sum.noLate"));
  else {
    const list = k.late
      .slice(0, 5)
      .map((m) => t("report.sum.lateItem", { no: m.moldNo, due: md(m.dueDate) }))
      .join(", ");
    out.push(t("report.sum.late", { n: k.late.length, list: list + (k.late.length > 5 ? ` ${t("report.sum.more", { n: k.late.length - 5 })}` : "") }));
  }
  if (r.warnings.unbilled.amount > 0) out.push(t("report.sum.unbilled", { amount: shortWon(r.warnings.unbilled.amount), n: r.warnings.unbilled.count }));
  const low = r.utilization.filter((u) => u.pct != null).sort((a, b) => a.pct! - b.pct!)[0];
  if (low) out.push(t("report.sum.lowUtil", { name: low.name, pct: low.pct! }));
  return out;
}
