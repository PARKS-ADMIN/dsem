import { Badge, cx } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { MoldStatus, OrderStatus, Signal } from "@/lib/types";

/** 신호등 점 (PRD 3장 5번: 초록 정상·노랑 주의·빨강 지연). 아직 계산 전이면 회색 */
export function SignalDot({ signal }: { signal: Signal | null }) {
  const color = signal === "green" ? "bg-ok" : signal === "yellow" ? "bg-warn" : signal === "red" ? "bg-bad" : "bg-slate-300";
  const label = t(`enums.signal.${signal ?? "none"}`);
  return <span role="img" aria-label={label} title={label} className={cx("inline-block h-3.5 w-3.5 shrink-0 rounded-full", color)} />;
}

/** 진척률 막대 */
export function ProgressBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2" title={`${v}%`}>
      <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200" aria-hidden>
        <div className="h-full rounded-full bg-brand-500" style={{ width: `${v}%` }} />
      </div>
      <span className="w-12 text-right text-sm text-slate-600 num">{v}%</span>
    </div>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const tone = status === "in_progress" ? "info" : status === "delivered" ? "ok" : "neutral";
  return <Badge tone={tone}>{t(`enums.orderStatus.${status}`)}</Badge>;
}

export function MoldStatusBadge({ status }: { status: MoldStatus }) {
  const tone = status === "cancelled" ? "neutral" : status === "done" || status === "delivered" ? "ok" : status === "waiting" ? "neutral" : "info";
  return <Badge tone={tone}>{t(`enums.moldStatus.${status}`)}</Badge>;
}

/** 납기 옆 D-day (지났으면 빨강, 3일 이내 노랑) */
export function DueBadge({ days, label }: { days: number; label: string }) {
  if (days > 3) return null;
  return <Badge tone={days < 0 ? "bad" : "warn"}>{label}</Badge>;
}
