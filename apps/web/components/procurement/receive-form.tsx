"use client";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { receivePurchaseOrder } from "@/lib/actions/procurement";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

/** [입고 처리] — 품목별 이번 입고 수량·입고일 (남은 수량이 기본값) */
export function ReceiveForm({ poId, today, items }: { poId: string; today: string; items: { id: string; description: string; qty: number; received_qty: number }[] }) {
  const open = items.filter((i) => i.received_qty < i.qty);
  const [date, setDate] = useState(today);
  const [qty, setQty] = useState<Record<string, number | "">>(() => Object.fromEntries(open.map((i) => [i.id, i.qty - i.received_qty])));
  const [state, action, pending] = useActionState<ActionState, FormData>(receivePurchaseOrder, {});

  // 저장 뒤 서버 값이 바뀌면 남은 수량으로 다시 채운다
  const sig = open.map((i) => `${i.id}:${i.received_qty}`).join("|");
  const [prev, setPrev] = useState(sig);
  if (sig !== prev) {
    setPrev(sig);
    setQty(Object.fromEntries(open.map((i) => [i.id, i.qty - i.received_qty])));
  }

  if (open.length === 0) return null;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("payload", JSON.stringify({ id: poId, received_on: date, items: open.map((i) => ({ id: i.id, qty: Number(qty[i.id] || 0) })) }));
        startTransition(() => action(fd));
      }}
    >
      <p className="text-sm text-slate-600">{t("procurement.receiveHelp")}</p>
      <div className="max-w-56">
        <Field label={t("procurement.receivedOn")} htmlFor="received-on" required>
          <Input id="received-on" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      </div>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {open.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 p-2.5">
            <span className="min-w-40 flex-1 font-semibold">{i.description}</span>
            <span className="text-sm text-slate-500 num">{t("procurement.remaining", { n: i.qty - i.received_qty })}</span>
            <Input
              aria-label={`${t("procurement.receiveQty")} ${i.description}`}
              type="number"
              min={0}
              max={i.qty - i.received_qty}
              step="any"
              className="w-28 num"
              value={qty[i.id] ?? ""}
              onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value === "" ? "" : Math.max(0, Number(e.target.value)) }))}
            />
          </li>
        ))}
      </ul>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && state.message && <Alert tone="ok">{state.message}</Alert>}
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {t("procurement.receive")}
      </Button>
    </form>
  );
}
