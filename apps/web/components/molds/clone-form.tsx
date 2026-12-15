"use client";
import { Copy } from "lucide-react";
import { useActionState, useState } from "react";
import { Alert, Button, Select } from "@/components/ui";
import { cloneMold } from "@/lib/actions/molds";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** S31 [복제해서 새 금형] — 넣을 수주를 고르고 복제 */
export function CloneForm({ moldId, orderId, orders }: { moldId: string; orderId: string; orders: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(cloneMold, {});
  if (!open)
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        <Copy className="h-4 w-4" /> {t("molds.clone")}
      </Button>
    );
  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-4">
      <p className="font-semibold">{t("molds.cloneTitle")}</p>
      <p className="text-sm text-slate-600">{t("molds.cloneHelp")}</p>
      <input type="hidden" name="mold_id" value={moldId} />
      <label className="block text-sm font-semibold text-slate-700">
        {t("molds.cloneTarget")}
        <Select name="order_id" defaultValue={orderId} className="mt-1">
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? t("common.saving") : t("molds.cloneDo")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
    </form>
  );
}
