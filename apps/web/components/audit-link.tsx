import Link from "next/link";
import { History } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { t } from "@/lib/i18n";

/** 상세 화면의 [변경 기록] 버튼 → 이 데이터의 감사로그만 (PRD S62) */
export function AuditLink({ table, row }: { table: string; row: string }) {
  return (
    <Link href={`/settings/audit?table=${table}&row=${row}`} className={buttonClass("secondary")} data-testid="audit-link">
      <History className="h-4 w-4" /> {t("audit.button")}
    </Link>
  );
}
