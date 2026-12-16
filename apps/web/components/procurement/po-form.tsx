"use client";
import { poLineAmount, poTotals } from "@mes/core";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, CardTitle, Field, Input, Select, buttonClass, cx, inputClass } from "@/components/ui";
import { loadMoldLinks, savePurchaseOrder } from "@/lib/actions/procurement";
import type { LinkOption } from "@/lib/data/procurement";
import { t } from "@/lib/i18n";
import { PO_TYPES, type ActionState, type PoType } from "@/lib/types";

export interface PoItemValue {
  part_id: string;
  task_id: string;
  description: string;
  spec: string;
  qty: number | "";
  unit_price: number | "";
}

export interface PoFormValues {
  id?: string;
  type: PoType;
  supplier_id: string;
  mold_id: string;
  order_date: string;
  due_date: string;
  memo: string;
  items: PoItemValue[];
}

const nf = (n: number) => n.toLocaleString("ko-KR");
const blank = (): PoItemValue => ({ part_id: "", task_id: "", description: "", spec: "", qty: 1, unit_price: "" });
const num = (v: string) => (v === "" ? "" : Math.max(0, Number(v)));

/** S53 발주 등록·수정 (작성 상태) */
export function PoForm(props: {
  initial: PoFormValues;
  suppliers: { id: string; name: string; supplier: boolean; outsourcer: boolean }[];
  molds: { id: string; label: string }[];
  links: { parts: LinkOption[]; tasks: LinkOption[] };
  cancelHref: string;
}) {
  const [v, setV] = useState<PoFormValues>(props.initial);
  const [links, setLinks] = useState(props.links);
  const [state, action, pending] = useActionState<ActionState, FormData>(savePurchaseOrder, {});
  const set = (patch: Partial<PoFormValues>) => setV((x) => ({ ...x, ...patch }));
  const setItem = (i: number, patch: Partial<PoItemValue>) => setV((x) => ({ ...x, items: x.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)) }));

  const outsourcing = v.type === "outsourcing";
  const fitting = props.suppliers.filter((s) => (outsourcing ? s.outsourcer : s.supplier));
  const supplierList = fitting.length > 0 ? fitting : props.suppliers;
  const linkList = outsourcing ? links.tasks : links.parts;
  const totals = poTotals(v.items.map((i) => ({ qty: Number(i.qty || 0), unitPrice: Number(i.unit_price || 0) })));

  async function changeMold(id: string) {
    set({ mold_id: id, items: v.items.map((i) => ({ ...i, part_id: "", task_id: "" })) });
    setLinks(id ? await loadMoldLinks(id) : { parts: [], tasks: [] });
  }

  function pickLink(i: number, id: string) {
    const o = linkList.find((x) => x.id === id);
    const it = v.items[i];
    setItem(i, {
      ...(outsourcing ? { task_id: id, part_id: "" } : { part_id: id, task_id: "" }),
      ...(o && !it.description.trim() ? { description: o.label.replace(/^\d+\.\s*/, "") } : {}),
      ...(o && !it.spec.trim() && o.spec ? { spec: o.spec } : {}),
      ...(o && !outsourcing && (it.qty === "" || it.qty === 1) ? { qty: o.qty || 1 } : {}),
    });
  }

  function submit(confirm: boolean) {
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        ...v,
        id: v.id ?? "",
        confirm,
        items: v.items.map((i) => ({
          part_id: outsourcing ? "" : i.part_id,
          task_id: outsourcing ? i.task_id : "",
          description: i.description,
          spec: i.spec,
          qty: Number(i.qty || 0),
          unit_price: Math.round(Number(i.unit_price || 0)),
        })),
      }),
    );
    startTransition(() => action(fd));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        submit(submitter?.value === "confirm");
      }}
    >
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("procurement.type")} htmlFor="po-type" required>
            <Select
              id="po-type"
              value={v.type}
              onChange={(e) => set({ type: e.target.value as PoType, supplier_id: "", items: v.items.map((i) => ({ ...i, part_id: "", task_id: "" })) })}
            >
              {PO_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`enums.poType.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t("procurement.supplier")}
            htmlFor="po-supplier"
            required
            hint={props.suppliers.length === 0 ? t("procurement.noSupplier") : fitting.length === 0 ? t("procurement.noFittingSupplier") : undefined}
          >
            <Select id="po-supplier" value={v.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })} required>
              <option value="">{t("procurement.selectSupplier")}</option>
              {supplierList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("procurement.mold")} htmlFor="po-mold" hint={t("procurement.moldHelp")}>
            <Select id="po-mold" value={v.mold_id} onChange={(e) => void changeMold(e.target.value)}>
              <option value="">{t("procurement.noMold")}</option>
              {props.molds.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("procurement.orderDate")} htmlFor="po-order-date" required>
              <Input id="po-order-date" type="date" value={v.order_date} onChange={(e) => set({ order_date: e.target.value })} required />
            </Field>
            <Field label={t("procurement.dueDate")} htmlFor="po-due">
              <Input id="po-due" type="date" value={v.due_date} min={v.order_date} onChange={(e) => set({ due_date: e.target.value })} />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label={t("procurement.memo")} htmlFor="po-memo">
              <textarea id="po-memo" rows={2} className={cx(inputClass, "py-2")} value={v.memo} onChange={(e) => set({ memo: e.target.value })} />
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("procurement.items")}</CardTitle>
        <p className="-mt-2 mb-3 text-[14px] text-slate-600">{outsourcing ? t("procurement.itemsHelpOut") : t("procurement.itemsHelp")}</p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[960px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="w-10 px-2 py-2 font-semibold">#</th>
                <th className="w-52 px-2 py-2 font-semibold">{outsourcing ? t("procurement.linkTask") : t("procurement.linkPart")}</th>
                <th className="px-2 py-2 font-semibold">{t("procurement.description")}</th>
                <th className="w-40 px-2 py-2 font-semibold">{t("procurement.spec")}</th>
                <th className="w-24 px-2 py-2 font-semibold">{t("procurement.qty")}</th>
                <th className="w-36 px-2 py-2 font-semibold">{t("procurement.unitPrice")}</th>
                <th className="w-32 px-2 py-2 text-right font-semibold">{t("procurement.amount")}</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody>
              {v.items.map((it, i) => {
                const n = i + 1;
                return (
                  <tr key={i} className="border-t border-slate-100" data-testid="po-item-row">
                    <td className="px-2 py-1.5 text-slate-500 num">{n}</td>
                    <td className="px-1 py-1.5">
                      <Select
                        aria-label={`${outsourcing ? t("procurement.linkTask") : t("procurement.linkPart")} ${n}`}
                        value={outsourcing ? it.task_id : it.part_id}
                        disabled={!v.mold_id}
                        onChange={(e) => pickLink(i, e.target.value)}
                      >
                        <option value="">{v.mold_id ? t("procurement.noLink") : t("procurement.pickMoldFirst")}</option>
                        {linkList.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-1 py-1.5">
                      <Input aria-label={`${t("procurement.description")} ${n}`} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} />
                    </td>
                    <td className="px-1 py-1.5">
                      <Input aria-label={`${t("procurement.spec")} ${n}`} value={it.spec} onChange={(e) => setItem(i, { spec: e.target.value })} />
                    </td>
                    <td className="px-1 py-1.5">
                      <Input
                        aria-label={`${t("procurement.qty")} ${n}`}
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        className="num"
                        value={it.qty}
                        onChange={(e) => setItem(i, { qty: num(e.target.value) })}
                      />
                    </td>
                    <td className="px-1 py-1.5">
                      <Input
                        aria-label={`${t("procurement.unitPrice")} ${n}`}
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        className="num"
                        value={it.unit_price}
                        onChange={(e) => setItem(i, { unit_price: num(e.target.value) })}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right num">{nf(poLineAmount(Number(it.qty || 0), Number(it.unit_price || 0)))}</td>
                    <td className="px-1 py-1.5 text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`${t("common.delete")} ${n}`}
                        disabled={v.items.length === 1}
                        onClick={() => set({ items: v.items.filter((_, idx) => idx !== i) })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
              <tr>
                <td colSpan={6} className="px-3 py-1.5 text-right font-semibold">
                  {t("procurement.supply")}
                </td>
                <td className="px-2 py-1.5 text-right font-semibold num" data-testid="po-supply">
                  {nf(totals.supply)}
                </td>
                <td />
              </tr>
              <tr>
                <td colSpan={6} className="px-3 py-1.5 text-right">
                  {t("procurement.vat")}
                </td>
                <td className="px-2 py-1.5 text-right num">{nf(totals.vat)}</td>
                <td />
              </tr>
              <tr>
                <td colSpan={6} className="px-3 py-1.5 text-right font-bold">
                  {t("procurement.total")}
                </td>
                <td className="px-2 py-1.5 text-right font-bold num">{nf(totals.total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="mt-3">
          <Button type="button" variant="secondary" onClick={() => set({ items: [...v.items, blank()] })}>
            <Plus className="h-4 w-4" /> {t("common.addRow")}
          </Button>
        </div>
      </Card>

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" value="save" variant="secondary" disabled={pending}>
          {t("procurement.saveDraft")}
        </Button>
        <Button type="submit" size="lg" value="confirm" disabled={pending} aria-busy={pending}>
          {pending ? t("common.saving") : t("procurement.saveConfirm")}
        </Button>
        <Link href={props.cancelHref} className={buttonClass("ghost", "lg")}>
          {t("common.cancel")}
        </Link>
      </div>
      <p className="text-sm text-slate-500">{t("procurement.confirmHelp")}</p>
    </form>
  );
}
