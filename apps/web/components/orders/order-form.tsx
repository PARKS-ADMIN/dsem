"use client";
import { allocationDiff, vatOf } from "@mes/core";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, CardTitle, Field, Input, Select, buttonClass, cx, inputClass } from "@/components/ui";
import { saveOrder } from "@/lib/actions/orders";
import { quickAddCustomer } from "@/lib/actions/partners";
import { t } from "@/lib/i18n";
import { DIE_TYPES, ORDER_STATUSES, type ActionState, type DieType, type OrderStatus } from "@/lib/types";

export interface OrderFormValues {
  id?: string;
  customer_id: string;
  order_date: string;
  project_name: string;
  part_no: string;
  part_name: string;
  due_date: string;
  amount: number | "";
  memo: string;
  status?: OrderStatus;
  molds: MoldRow[];
}

interface MoldRow {
  id?: string;
  mold_no?: string;
  op_no: string;
  die_type: DieType;
  name: string;
  amount: number | "";
}

const nf = (n: number) => n.toLocaleString("ko-KR");

/** "OP30" → 다음 "OP40" */
function nextOp(rows: MoldRow[]): string {
  const nums = rows.map((r) => Number(/(\d+)/.exec(r.op_no)?.[1] ?? 0));
  const max = nums.length ? Math.max(...nums) : 0;
  return `OP${max + 10}`;
}

/** S21 수주 등록·수정 */
export function OrderForm({ initial, customers: initialCustomers, cancelHref }: { initial: OrderFormValues; customers: { id: string; name: string }[]; cancelHref: string }) {
  const [v, setV] = useState<OrderFormValues>(initial);
  const [customers, setCustomers] = useState(initialCustomers);
  const [adding, setAdding] = useState(false);
  const [newCustomer, setNewCustomer] = useState("");
  const [customerMsg, setCustomerMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(saveOrder, {});
  const isEdit = Boolean(initial.id);

  const set = (patch: Partial<OrderFormValues>) => setV((x) => ({ ...x, ...patch }));
  const setMold = (i: number, patch: Partial<MoldRow>) => setV((x) => ({ ...x, molds: x.molds.map((m, idx) => (idx === i ? { ...m, ...patch } : m)) }));

  const amount = typeof v.amount === "number" ? v.amount : 0;
  const moldSum = v.molds.reduce((s, m) => s + (typeof m.amount === "number" ? m.amount : 0), 0);
  const diff = allocationDiff(amount, v.molds.map((m) => (typeof m.amount === "number" ? m.amount : 0)));
  const showAlloc = v.molds.length > 0 && (amount > 0 || moldSum > 0);
  const removedSaved = initial.molds.some((m) => m.id && !v.molds.some((x) => x.id === m.id));

  async function addCustomer() {
    const res = await quickAddCustomer(newCustomer);
    if (res.error || !res.id) {
      setCustomerMsg({ tone: "bad", text: res.error ?? t("common.unknownError") });
      return;
    }
    const added = { id: res.id, name: res.name ?? newCustomer };
    setCustomers((cs) => (cs.some((c) => c.id === added.id) ? cs : [...cs, added].sort((a, b) => a.name.localeCompare(b.name, "ko"))));
    set({ customer_id: added.id });
    setAdding(false);
    setNewCustomer("");
    setCustomerMsg({ tone: "ok", text: t("partners.quickAdded", { name: added.name }) });
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const payload = {
          ...v,
          id: v.id ?? "",
          amount: amount,
          molds: v.molds.map((m) => ({ id: m.id ?? "", op_no: m.op_no, die_type: m.die_type, name: m.name, amount: typeof m.amount === "number" ? m.amount : 0 })),
        };
        const fd = new FormData();
        fd.set("payload", JSON.stringify(payload));
        startTransition(() => action(fd));
      }}
    >
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("orders.customer")} htmlFor="customer" required hint={customers.length === 0 ? t("orders.noCustomer") : undefined}>
            <div className="flex gap-2">
              <Select id="customer" value={v.customer_id} onChange={(e) => set({ customer_id: e.target.value })} required>
                <option value="">{t("orders.selectCustomer")}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <Button type="button" variant="secondary" className="shrink-0" onClick={() => setAdding((a) => !a)}>
                {t("orders.addCustomer")}
              </Button>
            </div>
            {adding && (
              <div className="mt-2 flex gap-2">
                <Input
                  aria-label={t("partners.quickAddTitle")}
                  placeholder={t("partners.quickAddPlaceholder")}
                  value={newCustomer}
                  onChange={(e) => setNewCustomer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addCustomer();
                    }
                  }}
                  autoFocus
                />
                <Button type="button" onClick={() => void addCustomer()} disabled={!newCustomer.trim()}>
                  {t("partners.quickAdd")}
                </Button>
              </div>
            )}
            {customerMsg && <p className={cx("mt-1 text-[13px] font-medium", customerMsg.tone === "ok" ? "text-ok" : "text-bad")}>{customerMsg.text}</p>}
          </Field>
          <Field label={t("orders.orderDate")} htmlFor="order_date" required>
            <Input id="order_date" type="date" value={v.order_date} onChange={(e) => set({ order_date: e.target.value })} required />
          </Field>
          <Field label={t("orders.project")} htmlFor="project_name">
            <Input id="project_name" value={v.project_name} onChange={(e) => set({ project_name: e.target.value })} placeholder={t("orders.projectPlaceholder")} />
          </Field>
          <Field label={t("orders.partNo")} htmlFor="part_no">
            <Input id="part_no" value={v.part_no} onChange={(e) => set({ part_no: e.target.value })} placeholder={t("orders.partNoPlaceholder")} />
          </Field>
          <Field label={t("orders.partName")} htmlFor="part_name" required>
            <Input id="part_name" value={v.part_name} onChange={(e) => set({ part_name: e.target.value })} placeholder={t("orders.partNamePlaceholder")} required />
          </Field>
          <Field label={t("orders.dueDate")} htmlFor="due_date" required>
            <Input id="due_date" type="date" value={v.due_date} onChange={(e) => set({ due_date: e.target.value })} required />
          </Field>
          <Field
            label={t("orders.amount")}
            htmlFor="amount"
            hint={amount > 0 ? t("orders.vat", { vat: nf(vatOf(amount)), total: nf(amount + vatOf(amount)) }) : t("orders.amountHelp")}
          >
            <Input
              id="amount"
              type="number"
              min={0}
              step={10000}
              inputMode="numeric"
              className="num"
              value={v.amount}
              onChange={(e) => set({ amount: e.target.value === "" ? "" : Math.max(0, Math.round(Number(e.target.value))) })}
            />
          </Field>
          {isEdit && (
            <Field label={t("orders.status")} htmlFor="status">
              <Select id="status" value={v.status} onChange={(e) => set({ status: e.target.value as OrderStatus })}>
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`enums.orderStatus.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="md:col-span-2">
            <Field label={t("orders.memo")} htmlFor="memo">
              <textarea id="memo" rows={2} className={cx(inputClass, "py-2")} value={v.memo} onChange={(e) => set({ memo: e.target.value })} />
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("orders.moldsTitle")}</CardTitle>
        <p className="-mt-2 mb-3 text-[14px] text-slate-600">{t("orders.moldsHelp")}</p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[720px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="w-36 px-3 py-2 font-semibold">{t("molds.moldNo")}</th>
                <th className="w-28 px-3 py-2 font-semibold">{t("orders.opNo")}</th>
                <th className="w-44 px-3 py-2 font-semibold">{t("orders.dieType")}</th>
                <th className="px-3 py-2 font-semibold">{t("orders.moldName")}</th>
                <th className="w-48 px-3 py-2 font-semibold">{t("orders.moldAmount")}</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody>
              {v.molds.map((m, i) => (
                <tr key={m.id ?? `new-${i}`} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-mono text-sm text-slate-500">{m.mold_no ?? t("common.auto")}</td>
                  <td className="px-2 py-1.5">
                    <Input aria-label={`${t("orders.opNo")} ${i + 1}`} value={m.op_no} onChange={(e) => setMold(i, { op_no: e.target.value })} />
                  </td>
                  <td className="px-2 py-1.5">
                    <Select aria-label={`${t("orders.dieType")} ${i + 1}`} value={m.die_type} onChange={(e) => setMold(i, { die_type: e.target.value as DieType })}>
                      {DIE_TYPES.map((d) => (
                        <option key={d} value={d}>
                          {t(`enums.dieType.${d}`)}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      aria-label={`${t("orders.moldName")} ${i + 1}`}
                      placeholder={t("orders.moldNamePlaceholder")}
                      value={m.name}
                      onChange={(e) => setMold(i, { name: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      aria-label={`${t("orders.moldAmount")} ${i + 1}`}
                      type="number"
                      min={0}
                      step={10000}
                      inputMode="numeric"
                      className="num"
                      value={m.amount}
                      onChange={(e) => setMold(i, { amount: e.target.value === "" ? "" : Math.max(0, Math.round(Number(e.target.value))) })}
                    />
                  </td>
                  <td className="px-1 py-1.5 text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={`${t("orders.removeMold")} ${i + 1}`}
                      title={t("orders.removeMold")}
                      onClick={() => setV((x) => ({ ...x, molds: x.molds.filter((_, idx) => idx !== i) }))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
            {v.molds.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                <tr>
                  <td colSpan={4} className="px-3 py-2 text-right font-semibold">
                    {t("common.total")}
                  </td>
                  <td className="px-3 py-2 font-semibold num">{nf(moldSum)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setV((x) => ({ ...x, molds: [...x.molds, { op_no: nextOp(x.molds), die_type: x.molds.length === 0 ? "draw" : "trim_pierce", name: "", amount: "" }] }))}
          >
            <Plus className="h-4 w-4" /> {t("orders.addMold").replace("+ ", "")}
          </Button>
        </div>
        {showAlloc && (
          <div className="mt-3">
            {diff === 0 ? (
              <Alert tone="ok">{t("orders.allocOk")}</Alert>
            ) : (
              <Alert tone="warn">{t("orders.allocMismatch", { diff: `${diff > 0 ? "+" : ""}${nf(diff)}` })}</Alert>
            )}
          </div>
        )}
        {removedSaved && (
          <div className="mt-3">
            <Alert tone="warn">{t("orders.removedNote")}</Alert>
          </div>
        )}
      </Card>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={pending} aria-busy={pending}>
          {pending ? t("orders.saving") : t("orders.save")}
        </Button>
        <Link href={cancelHref} className={buttonClass("secondary", "lg")}>
          {t("common.cancel")}
        </Link>
      </div>
    </form>
  );
}
