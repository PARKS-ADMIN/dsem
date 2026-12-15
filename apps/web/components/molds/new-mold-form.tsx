"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Alert, Button, Card, Field, Input, Select, buttonClass } from "@/components/ui";
import { addMold } from "@/lib/actions/molds";
import { t } from "@/lib/i18n";
import { DIE_TYPES, type ActionState } from "@/lib/types";

/** S30 [+ 금형 등록] — 수주를 골라 금형 1개 추가 */
export function NewMoldForm({ orders, orderId }: { orders: { id: string; label: string }[]; orderId?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addMold, {});
  return (
    <Card>
      <form action={action} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label={t("molds.selectOrder")} htmlFor="order_id" required hint={orders.length === 0 ? t("molds.noOrder") : t("molds.newHelp")}>
            <Select id="order_id" name="order_id" defaultValue={orderId ?? ""} required>
              <option value="">{t("molds.selectOrder")}</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t("orders.opNo")} htmlFor="op_no">
          <Input id="op_no" name="op_no" placeholder="OP50" />
        </Field>
        <Field label={t("orders.dieType")} htmlFor="die_type">
          <Select id="die_type" name="die_type" defaultValue="other">
            {DIE_TYPES.map((d) => (
              <option key={d} value={d}>
                {t(`enums.dieType.${d}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("orders.moldName")} htmlFor="name" hint={t("orders.moldNamePlaceholder")}>
          <Input id="name" name="name" />
        </Field>
        <Field label={t("orders.moldAmount")} htmlFor="amount">
          <Input id="amount" name="amount" type="number" min={0} step={10000} className="num" />
        </Field>
        <Field label={t("molds.dueDate")} htmlFor="due_date" hint={t("orders.dueDate")}>
          <Input id="due_date" name="due_date" type="date" />
        </Field>
        <div className="flex items-end gap-2 md:col-span-2">
          <Button type="submit" disabled={pending || orders.length === 0}>
            {pending ? t("common.saving") : t("common.save")}
          </Button>
          <Link href="/molds" className={buttonClass("secondary")}>
            {t("common.cancel")}
          </Link>
        </div>
        {state.error && (
          <div className="md:col-span-2">
            <Alert tone="bad">{state.error}</Alert>
          </div>
        )}
      </form>
    </Card>
  );
}
