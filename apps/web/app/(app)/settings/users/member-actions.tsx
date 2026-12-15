"use client";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/ui";
import { setMember } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import { ROLES, type ActionState, type MemberStatus, type Role } from "@/lib/types";

/** 승인 대기자: 역할 고르고 [승인]/[거절]. 사용자: 역할 바꾸기·비활성화 */
export function MemberActions({
  membershipId,
  role,
  status,
  mode,
}: {
  membershipId: string;
  role: Role;
  status: MemberStatus;
  mode: "approve" | "manage";
}) {
  const [selected, setSelected] = useState<Role>(role);
  const [state, action] = useActionState<ActionState, FormData>(setMember, {});

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        aria-label={t("settings.role")}
        value={selected}
        onChange={(e) => setSelected(e.target.value as Role)}
        className="!w-48"
        disabled={mode === "manage" && status !== "active"}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {t(`roles.${r}`)}
          </option>
        ))}
      </Select>

      {mode === "approve" ? (
        <>
          <form action={action}>
            <input type="hidden" name="membership_id" value={membershipId} />
            <input type="hidden" name="role" value={selected} />
            <input type="hidden" name="status" value="active" />
            <SubmitButton>{t("settings.approve")}</SubmitButton>
          </form>
          <form action={action}>
            <input type="hidden" name="membership_id" value={membershipId} />
            <input type="hidden" name="role" value={selected} />
            <input type="hidden" name="status" value="rejected" />
            <SubmitButton variant="danger">{t("settings.reject")}</SubmitButton>
          </form>
        </>
      ) : (
        <>
          {status === "active" && selected !== role && (
            <form action={action}>
              <input type="hidden" name="membership_id" value={membershipId} />
              <input type="hidden" name="role" value={selected} />
              <input type="hidden" name="status" value="active" />
              <SubmitButton>{t("common.save")}</SubmitButton>
            </form>
          )}
          <form action={action}>
            <input type="hidden" name="membership_id" value={membershipId} />
            <input type="hidden" name="role" value={role} />
            <input type="hidden" name="status" value={status === "active" ? "disabled" : "active"} />
            <SubmitButton variant="ghost">{status === "active" ? t("settings.disable") : t("settings.enable")}</SubmitButton>
          </form>
        </>
      )}
      {state.error && <span className="w-full text-sm text-bad">{state.error}</span>}
    </div>
  );
}
