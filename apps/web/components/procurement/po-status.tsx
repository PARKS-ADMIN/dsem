import { dDayLabel, poDueTone } from "@mes/core";
import { Badge } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { PoStatus } from "@/lib/types";

export function PoStatusBadge({ status }: { status: PoStatus }) {
  const tone = status === "received" ? "ok" : status === "partial" ? "warn" : status === "ordered" ? "info" : "neutral";
  return (
    <span data-status={status}>
      <Badge tone={tone}>{t(`enums.poStatus.${status}`)}</Badge>
    </span>
  );
}

/** 발주 납기 D-day: 지남 빨강, 2일 이내 노랑 (입고 끝난 발주는 표시 안 함) */
export function PoDueBadge({ due, today, status }: { due: string | null; today: string; status: PoStatus }) {
  const tone = poDueTone(due, today, status);
  if (!tone || !due) return null;
  return (
    <span data-due={tone}>
      <Badge tone={tone === "late" ? "bad" : "warn"}>{dDayLabel(today, due)}</Badge>
    </span>
  );
}
