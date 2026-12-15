"use client";
import { useState, useTransition } from "react";
import { Select } from "@/components/ui";
import { setMoldField } from "@/lib/actions/molds";
import { t } from "@/lib/i18n";
import { MOLD_STATUSES, type MoldStatus } from "@/lib/types";

/** S31 상단: 상태·담당자를 고르면 바로 저장 */
export function MoldQuickControls({
  moldId,
  status,
  managerId,
  members,
  canCancel,
}: {
  moldId: string;
  status: MoldStatus;
  managerId: string | null;
  members: { id: string; name: string }[];
  canCancel: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = (patch: Parameters<typeof setMoldField>[1]) =>
    start(async () => {
      const res = await setMoldField(moldId, patch);
      setError(res.error ?? null);
      setSaved(!res.error);
    });
  const statuses = canCancel || status === "cancelled" ? [...MOLD_STATUSES, "cancelled" as const] : MOLD_STATUSES;

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-semibold text-slate-600">
        {t("molds.status")}
        <Select className="mt-1 w-36" value={status} disabled={pending} onChange={(e) => save({ status: e.target.value as MoldStatus })}>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {t(`enums.moldStatus.${s}`)}
            </option>
          ))}
        </Select>
      </label>
      <label className="text-sm font-semibold text-slate-600">
        {t("molds.manager")}
        <Select className="mt-1 w-44" value={managerId ?? ""} disabled={pending} onChange={(e) => save({ manager_user_id: e.target.value || null })}>
          <option value="">{t("molds.noManager")}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </label>
      <span className="pb-3 text-sm" role="status">
        {pending ? t("common.saving") : error ? <span className="text-bad">{error}</span> : saved ? <span className="text-ok">{t("common.saved")}</span> : null}
      </span>
    </div>
  );
}
