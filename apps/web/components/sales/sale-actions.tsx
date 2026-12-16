"use client";
import { useActionState } from "react";
import { cancelSale } from "@/lib/actions/sales";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** 매출 [취소] — 수금이 배분돼 있으면 DB 가 막고, 그 이유를 바로 옆에 보여 준다 */
export function CancelSaleButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(cancelSale, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="text-sm font-semibold text-bad hover:underline disabled:text-slate-400"
        onClick={(e) => {
          if (!window.confirm(t("sales.confirmCancel"))) e.preventDefault();
        }}
      >
        {t("sales.cancelSale")}
      </button>
      {state.error && (
        <span role="alert" className="ml-2 whitespace-normal text-xs font-semibold text-bad">
          {state.error}
        </span>
      )}
    </form>
  );
}
