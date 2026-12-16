import { Badge } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { ChangeStatus, ChangeType } from "@/lib/types";

export function ChangeStatusBadge({ status }: { status: ChangeStatus }) {
  const tone = status === "done" ? "ok" : status === "in_progress" ? "info" : "warn";
  return (
    <span data-status={status}>
      <Badge tone={tone}>{t(`enums.changeStatus.${status}`)}</Badge>
    </span>
  );
}

export function ChangeTypeBadge({ type, round }: { type: ChangeType; round?: number | null }) {
  const tone = type === "defect" ? "bad" : type === "customer_request" ? "info" : "neutral";
  return (
    <span data-type={type}>
      <Badge tone={tone}>
        {t(`enums.changeType.${type}`)}
        {type === "tryout_issue" && round ? ` ${t("changes.roundN", { n: round })}` : ""}
      </Badge>
    </span>
  );
}
