"use client";
import { vatOf } from "@mes/core";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, Field, Input, Select, buttonClass } from "@/components/ui";
import { saveSale } from "@/lib/actions/sales";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

type OrderOpt = { id: string; label: string; amount: number; molds: { id: string; label: string; amount: number }[] };

const fmt = (n: number) => n.toLocaleString("ko-KR");

/** S24 매출 등록 — 공급가를 넣으면 세액 10% 자동 (고칠 수 있음) */
export function SaleForm({ orders, defaultOrder, today, back, soldByOrder }: { orders: OrderOpt[]; defaultOrder: string; today: string; back: string; soldByOrder: Record<string, number> }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveSale, {});
  const [orderId, setOrderId] = useState(defaultOrder);
  const [moldId, setMoldId] = useState("");
  const [supply, setSupply] = useState("");
  const [vat, setVat] = useState("");
  const [vatTouched, setVatTouched] = useState(false);
  const order = orders.find((o) => o.id === orderId);
  const sold = soldByOrder[orderId] ?? 0;
  const supplyN = Number(supply.replace(/,/g, "")) || 0;
  const vatN = Number(vat.replace(/,/g, "")) || 0;

  function onSupply(v: string) {
    setSupply(v);
    if (!vatTouched) setVat(String(vatOf(Number(v) || 0)));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="back" value={back} />
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("sales.order")} htmlFor="sale-order" required>
            <Select
              id="sale-order"
              name="order_id"
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
                setMoldId("");
              }}
            >
              <option value="">{t("sales.selectOrder")}</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("sales.mold")} htmlFor="sale-mold" hint={t("sales.moldHint")}>
            <Select
              id="sale-mold"
              name="mold_id"
              value={moldId}
              disabled={!order}
              onChange={(e) => {
                setMoldId(e.target.value);
                const m = order?.molds.find((x) => x.id === e.target.value);
                if (m && m.amount > 0 && !supply) onSupply(String(m.amount));
              }}
            >
              <option value="">{t("sales.wholeOrder")}</option>
              {order?.molds.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.amount > 0 ? ` · ${fmt(m.amount)}원` : ""}
                </option>
              ))}
            </Select>
          </Field>
          {order && (
            <p className="text-sm text-slate-600 md:col-span-2" data-testid="order-sold">
              {t("sales.orderSold", { amount: fmt(order.amount), sold: fmt(sold), left: fmt(order.amount - sold) })}
            </p>
          )}
          <Field label={t("sales.salesDate")} htmlFor="sale-date" required hint={t("sales.salesDateHint")}>
            <Input id="sale-date" name="sales_date" type="date" defaultValue={today} required />
          </Field>
          <div />
          <Field label={t("sales.supply")} htmlFor="sale-supply" required>
            <Input id="sale-supply" name="supply_amount" type="number" min={1} step={1} inputMode="numeric" className="num" value={supply} onChange={(e) => onSupply(e.target.value)} required />
          </Field>
          <Field label={t("sales.vat")} htmlFor="sale-vat" hint={t("sales.vatHint")}>
            <Input
              id="sale-vat"
              name="vat_amount"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              className="num"
              value={vat}
              onChange={(e) => {
                setVat(e.target.value);
                setVatTouched(true);
              }}
            />
          </Field>
          <p className="text-lg font-semibold md:col-span-2" data-testid="sale-total">
            {t("sales.totalWithVat")} <span className="num">{fmt(supplyN + vatN)}</span>원
          </p>
          <div className="md:col-span-2">
            <Field label={t("sales.memo")} htmlFor="sale-memo">
              <Input id="sale-memo" name="memo" maxLength={500} placeholder={t("sales.memoHint")} />
            </Field>
          </div>
        </div>
      </Card>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? t("common.saving") : t("sales.saveSale")}
        </Button>
        <Link href={back} className={buttonClass("ghost")}>
          {t("common.cancel")}
        </Link>
      </div>
    </form>
  );
}
