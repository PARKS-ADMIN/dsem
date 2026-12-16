"use client";
import { allocationErrors, autoAllocate } from "@mes/core";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, Field, Input, Select, buttonClass, cx } from "@/components/ui";
import { savePayment } from "@/lib/actions/sales";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export interface OpenSale {
  id: string;
  salesDate: string;
  orderNo: string;
  partName: string;
  moldNo: string | null;
  total: number;
  outstanding: number;
  days: number;
}

const METHODS = ["transfer", "bill", "e_bill", "card", "cash"] as const;
const fmt = (n: number) => n.toLocaleString("ko-KR");
const num = (s: string) => Math.max(0, Math.floor(Number(s.replace(/,/g, "")) || 0));

/** S25 수금 등록 — 받은 금액을 미수 매출에 나눠 배분 (오래된 것부터 자동 채우기) */
export function PaymentForm({ customerId, sales, today, back }: { customerId: string; sales: OpenSale[]; today: string; back: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(savePayment, {});
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<(typeof METHODS)[number]>("transfer");
  const [memo, setMemo] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});

  const amountN = num(amount);
  const openTotal = sales.reduce((s, x) => s + x.outstanding, 0);
  const rows = sales.map((s) => ({ id: s.id, amount: num(alloc[s.id] ?? ""), outstanding: s.outstanding }));
  const err = allocationErrors(amountN, rows);
  const left = amountN - err.sum;
  const blocked = amountN <= 0 || err.overSales.length > 0 || err.overPayment;

  function fill(v: number) {
    const a = autoAllocate(v, sales);
    setAlloc(Object.fromEntries(Object.entries(a).map(([k, n]) => [k, String(n)])));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (blocked) return;
        const fd = new FormData();
        fd.set("back", back);
        fd.set(
          "payload",
          JSON.stringify({
            partner_id: customerId,
            paid_on: paidOn,
            amount: amountN,
            method,
            memo,
            allocations: rows.filter((r) => r.amount > 0).map((r) => ({ sales_id: r.id, amount: r.amount })),
          }),
        );
        startTransition(() => action(fd));
      }}
    >
      <Card>
        <div className="grid gap-4 md:grid-cols-[12rem_14rem_12rem_1fr]">
          <Field label={t("sales.paidOn")} htmlFor="pay-date" required>
            <Input id="pay-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
          </Field>
          <Field label={t("sales.payAmount")} htmlFor="pay-amount" required>
            <Input
              id="pay-amount"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className="num"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                fill(num(e.target.value));
              }}
              required
            />
          </Field>
          <Field label={t("sales.method")} htmlFor="pay-method">
            <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as (typeof METHODS)[number])}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`sales.methods.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("sales.memo")} htmlFor="pay-memo">
            <Input id="pay-memo" value={memo} maxLength={500} onChange={(e) => setMemo(e.target.value)} placeholder={t("sales.payMemoHint")} />
          </Field>
        </div>
        {amountN > openTotal && (
          <div className="mt-3">
            <Alert tone="warn">{t("sales.overOutstanding", { open: fmt(openTotal), left: fmt(amountN - openTotal) })}</Alert>
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            {t("sales.openSales")} <span className="text-base font-medium text-slate-500">({sales.length})</span>
          </h2>
          <Button type="button" variant="secondary" onClick={() => fill(amountN)} disabled={amountN <= 0}>
            {t("sales.autoFill")}
          </Button>
        </div>
        {sales.length === 0 ? (
          <p className="text-slate-500">{t("sales.noOpenSales")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[15px]" data-testid="alloc-table">
              <thead className="bg-slate-50 text-left text-sm text-slate-600">
                <tr>
                  <th className="px-2 py-2 font-semibold">{t("sales.salesDate")}</th>
                  <th className="px-2 py-2 font-semibold">{t("sales.order")}</th>
                  <th className="px-2 py-2 text-right font-semibold">{t("sales.days")}</th>
                  <th className="px-2 py-2 text-right font-semibold">{t("sales.totalWithVat")}</th>
                  <th className="px-2 py-2 text-right font-semibold">{t("sales.outstanding")}</th>
                  <th className="px-2 py-2 text-right font-semibold">{t("sales.allocAmount")}</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => {
                  const over = err.overSales.includes(s.id);
                  return (
                    <tr key={s.id} className="border-t border-slate-100" data-testid="alloc-row" data-order={s.orderNo}>
                      <td className="px-2 py-2 num">{s.salesDate}</td>
                      <td className="px-2 py-2">
                        <span className="font-mono text-sm font-semibold">{s.orderNo}</span>
                        <span className="ml-2 text-sm text-slate-500">
                          {s.partName}
                          {s.moldNo ? ` · ${s.moldNo}` : ""}
                        </span>
                      </td>
                      <td className={cx("px-2 py-2 text-right num", s.days > 60 && "font-semibold text-bad")}>{t("sales.daysN", { n: s.days })}</td>
                      <td className="px-2 py-2 text-right num">{fmt(s.total)}</td>
                      <td className="px-2 py-2 text-right num">{fmt(s.outstanding)}</td>
                      <td className="px-2 py-2 text-right">
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          aria-label={t("sales.allocFor", { order: s.orderNo, date: s.salesDate })}
                          className={cx("ml-auto w-40 text-right num", over && "border-bad ring-2 ring-red-100")}
                          value={alloc[s.id] ?? ""}
                          onChange={(e) => setAlloc({ ...alloc, [s.id]: e.target.value })}
                        />
                        {over && <p className="mt-1 text-xs font-semibold text-bad">{t("sales.overSale")}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-semibold">
                <tr>
                  <td className="px-2 py-2" colSpan={4}>
                    {t("common.total")}
                  </td>
                  <td className="px-2 py-2 text-right num">{fmt(openTotal)}</td>
                  <td className="px-2 py-2 text-right num" data-testid="alloc-sum">
                    {fmt(err.sum)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className={cx("mt-3 text-sm", err.overPayment ? "font-semibold text-bad" : "text-slate-600")} data-testid="alloc-left">
          {err.overPayment ? t("sales.overPayment") : left > 0 ? t("sales.unallocated", { n: fmt(left) }) : t("sales.allAllocated")}
        </p>
      </Card>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending || blocked}>
          {pending ? t("common.saving") : t("sales.savePayment")}
        </Button>
        <Link href={back} className={buttonClass("ghost")}>
          {t("common.cancel")}
        </Link>
      </div>
    </form>
  );
}
