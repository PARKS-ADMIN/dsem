"use client";
import { parseOrderPaste } from "@mes/core";
import Link from "next/link";
import { startTransition, useActionState, useMemo, useState } from "react";
import { Alert, Button, Card, buttonClass, cx } from "@/components/ui";
import { importOrders } from "@/lib/actions/sales";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

const key = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** S20 [엑셀에서 붙여넣기] — 엑셀에서 복사한 줄을 붙여 넣으면 미리 보고 한 번에 저장 */
export function PasteImport({ customers, today }: { customers: string[]; today: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(importOrders, {});
  const [text, setText] = useState("");
  const [create, setCreate] = useState(true);
  const rows = useMemo(() => parseOrderPaste(text, today), [text, today]);
  const known = useMemo(() => new Set(customers.map(key)), [customers]);
  const bad = rows.filter((r) => r.errors.length > 0).length;
  const newCustomers = [...new Set(rows.filter((r) => r.customer && !known.has(key(r.customer))).map((r) => r.customer))];
  const blocked = rows.length === 0 || bad > 0 || (newCustomers.length > 0 && !create);

  return (
    <div className="space-y-5">
      <Card>
        <p className="mb-2 text-[15px] text-slate-700">{t("orders.paste.help")}</p>
        <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 font-mono text-sm text-slate-600">{t("orders.paste.columns")}</p>
        <textarea
          aria-label={t("orders.paste.area")}
          className="block min-h-48 w-full rounded-lg border border-slate-300 p-3 font-mono text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
          placeholder={t("orders.paste.placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Card>

      {rows.length > 0 && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">
            {t("orders.paste.preview")} <span className="text-base font-medium text-slate-500">({rows.length})</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[15px]" data-testid="paste-preview">
              <thead className="bg-slate-50 text-left text-sm text-slate-600">
                <tr>
                  <th className="px-2 py-2 font-semibold">#</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.customer")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.orderDate")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.project")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.partNo")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.partName")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.dueDate")}</th>
                  <th className="px-2 py-2 text-right font-semibold">{t("orders.amount")}</th>
                  <th className="px-2 py-2 font-semibold">{t("orders.paste.check")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const e = (k: (typeof r.errors)[number]) => (r.errors.includes(k) ? "bg-red-50 text-bad font-semibold" : "");
                  return (
                    <tr key={r.line} className="border-t border-slate-100" data-testid="paste-row" data-ok={r.errors.length === 0 ? "1" : "0"}>
                      <td className="px-2 py-2 text-slate-500 num">{r.line}</td>
                      <td className={cx("px-2 py-2", e("customer"))}>
                        {r.customer || "–"}
                        {r.customer && !known.has(key(r.customer)) && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">{t("orders.paste.newCustomer")}</span>}
                      </td>
                      <td className={cx("px-2 py-2 num", e("order_date"))}>{r.order_date || "?"}</td>
                      <td className="px-2 py-2">{r.project_name}</td>
                      <td className="px-2 py-2 font-mono text-sm">{r.part_no}</td>
                      <td className={cx("px-2 py-2", e("part_name"))}>{r.part_name || "–"}</td>
                      <td className={cx("px-2 py-2 num", e("due_date"))}>{r.due_date || "?"}</td>
                      <td className={cx("px-2 py-2 text-right num", e("amount"))}>{r.amount.toLocaleString("ko-KR")}</td>
                      <td className="px-2 py-2 text-sm">
                        {r.errors.length === 0 ? (
                          <span className="text-ok">{t("orders.paste.ok")}</span>
                        ) : (
                          <span className="text-bad">{r.errors.map((k) => t(`orders.paste.err.${k}`)).join(", ")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {newCustomers.length > 0 && (
            <label className="mt-3 flex items-center gap-2 text-[15px]">
              <input type="checkbox" className="h-5 w-5" checked={create} onChange={(e) => setCreate(e.target.checked)} />
              {t("orders.paste.createCustomers", { names: newCustomers.join(", ") })}
            </label>
          )}
          {bad > 0 && (
            <div className="mt-3">
              <Alert tone="warn">{t("orders.paste.fixFirst", { n: bad })}</Alert>
            </div>
          )}
        </Card>
      )}

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={pending || blocked}
          onClick={() => {
            const fd = new FormData();
            fd.set(
              "payload",
              JSON.stringify({
                createCustomers: create,
                rows: rows.map((r) => ({ customer: r.customer, order_date: r.order_date, project_name: r.project_name, part_no: r.part_no, part_name: r.part_name, due_date: r.due_date, amount: r.amount })),
              }),
            );
            startTransition(() => action(fd));
          }}
        >
          {pending ? t("common.saving") : t("orders.paste.save", { n: rows.length })}
        </Button>
        <Link href="/orders" className={buttonClass("ghost")}>
          {t("common.cancel")}
        </Link>
      </div>
    </div>
  );
}
