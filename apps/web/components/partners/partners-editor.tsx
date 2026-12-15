"use client";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, cx } from "@/components/ui";
import { savePartners } from "@/lib/actions/partners";
import { t } from "@/lib/i18n";
import type { ActionState, Partner } from "@/lib/types";

type Row = Omit<Partner, "id" | "biz_no" | "contact_name" | "phone" | "email" | "memo"> & {
  id?: string;
  biz_no: string;
  contact_name: string;
  phone: string;
  email: string;
  memo: string;
};

const cell =
  "block w-full min-h-10 rounded-md border border-transparent bg-transparent px-2 text-[15px] hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none";

function toRow(p: Partner): Row {
  return {
    ...p,
    biz_no: p.biz_no ?? "",
    contact_name: p.contact_name ?? "",
    phone: p.phone ?? "",
    email: p.email ?? "",
    memo: p.memo ?? "",
  };
}

const blank = (): Row => ({
  name: "",
  is_customer: true,
  is_supplier: false,
  is_outsourcer: false,
  biz_no: "",
  contact_name: "",
  phone: "",
  email: "",
  memo: "",
  active: true,
});

/** S54 거래처 관리 — 엑셀처럼 칸을 눌러 바로 고친다 */
export function PartnersEditor({ partners, orderCounts }: { partners: Partner[]; orderCounts: Record<string, number> }) {
  const initial = partners.map(toRow);
  const [rows, setRows] = useState<Row[]>(initial);
  const [state, action, pending] = useActionState<ActionState, FormData>(savePartners, {});

  // 저장 후 서버 값으로 다시 맞춘다 (equipment-editor 와 같은 방식)
  const signature = partners.map((p) => JSON.stringify(p)).join("|");
  const [prevSignature, setPrevSignature] = useState(signature);
  if (signature !== prevSignature) {
    setPrevSignature(signature);
    setRows(initial);
  }

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const text = (i: number, key: "name" | "biz_no" | "contact_name" | "phone" | "email" | "memo", label: string, width = "") => (
    <td className={cx("px-1 py-1", width)}>
      <input aria-label={`${label} ${i + 1}`} className={cell} value={rows[i][key]} onChange={(e) => update(i, { [key]: e.target.value })} />
    </td>
  );
  const check = (i: number, key: "is_customer" | "is_supplier" | "is_outsourcer", label: string) => (
    <td className="px-1 py-1 text-center">
      <input
        type="checkbox"
        aria-label={`${label} ${i + 1}`}
        className="h-5 w-5 accent-brand-600"
        checked={rows[i][key]}
        onChange={(e) => update(i, { [key]: e.target.checked })}
      />
    </td>
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="rows" value={JSON.stringify(rows.map((r) => ({ ...r, id: r.id ?? "" })))} />
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1100px] text-[15px]">
          <thead className="bg-slate-50 text-left text-sm text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">{t("partners.name")}</th>
              <th className="w-16 px-1 py-2 text-center font-semibold">{t("partners.customer")}</th>
              <th className="w-20 px-1 py-2 text-center font-semibold">{t("partners.supplier")}</th>
              <th className="w-20 px-1 py-2 text-center font-semibold">{t("partners.outsourcer")}</th>
              <th className="w-36 px-3 py-2 font-semibold">{t("partners.bizNo")}</th>
              <th className="w-28 px-3 py-2 font-semibold">{t("partners.contact")}</th>
              <th className="w-36 px-3 py-2 font-semibold">{t("partners.phone")}</th>
              <th className="w-48 px-3 py-2 font-semibold">{t("partners.email")}</th>
              <th className="px-3 py-2 font-semibold">{t("partners.memo")}</th>
              <th className="w-14 px-2 py-2 text-right font-semibold">{t("partners.orders")}</th>
              <th className="w-12" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="px-3 py-8 text-center text-slate-500">
                  {t("partners.empty")}
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r.id ?? `new-${i}`} className={cx("border-t border-slate-100", !r.active && "opacity-50")}>
                {text(i, "name", t("partners.name"))}
                {check(i, "is_customer", t("partners.customer"))}
                {check(i, "is_supplier", t("partners.supplier"))}
                {check(i, "is_outsourcer", t("partners.outsourcer"))}
                {text(i, "biz_no", t("partners.bizNo"))}
                {text(i, "contact_name", t("partners.contact"))}
                {text(i, "phone", t("partners.phone"))}
                {text(i, "email", t("partners.email"))}
                {text(i, "memo", t("partners.memo"))}
                <td className="px-2 py-1 text-right text-slate-600 num">{r.id ? (orderCounts[r.id] ?? 0) : ""}</td>
                <td className="px-1 py-1 text-center">
                  {r.id ? (
                    <Button
                      type="button"
                      variant="ghost"
                      title={r.active ? t("partners.inactive") : t("partners.reactivate")}
                      aria-label={r.active ? t("partners.inactive") : t("partners.reactivate")}
                      onClick={() => update(i, { active: !r.active })}
                    >
                      {r.active ? <Trash2 className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" aria-label={t("common.delete")} onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => setRows((rs) => [...rs, blank()])}>
          <Plus className="h-4 w-4" /> {t("partners.add").replace("+ ", "")}
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
      </div>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
