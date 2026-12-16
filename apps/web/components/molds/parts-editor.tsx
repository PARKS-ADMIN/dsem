"use client";
import { parsePartRows } from "@mes/core";
import { ClipboardPaste, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, buttonClass, cx, inputClass } from "@/components/ui";
import { saveParts } from "@/lib/actions/molds";
import type { PartRow } from "@/lib/data/molds";
import { t } from "@/lib/i18n";
import { PART_SOURCES, PART_STATUSES, type ActionState, type PartSource, type PartStatus } from "@/lib/types";

interface Row {
  id?: string;
  part_no: string;
  name: string;
  material: string;
  spec: string;
  qty: number | "";
  source: PartSource;
  status: PartStatus;
}

const cell =
  "block w-full min-h-10 rounded-md border border-transparent bg-transparent px-2 text-[15px] hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none disabled:hover:border-transparent";

const toRow = (p: PartRow): Row => ({
  id: p.id,
  part_no: p.part_no ?? "",
  name: p.name,
  material: p.material ?? "",
  spec: p.spec ?? "",
  qty: p.qty,
  source: p.source,
  status: p.status,
});
const blank = (): Row => ({ part_no: "", name: "", material: "", spec: "", qty: 1, source: "make", status: "waiting" });

/** S31 파트리스트 탭 — 엑셀형 표 + 엑셀에서 붙여넣기 */
export function PartsEditor({ moldId, parts, editable }: { moldId: string; parts: PartRow[]; editable: boolean }) {
  const initial = parts.map(toRow);
  const [rows, setRows] = useState<Row[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [state, action, pending] = useActionState<ActionState, FormData>(saveParts, {});
  const [picked, setPicked] = useState<string[]>([]);

  const signature = parts.map((p) => JSON.stringify(p)).join("|");
  const [prevSignature, setPrevSignature] = useState(signature);
  if (signature !== prevSignature) {
    setPrevSignature(signature);
    setRows(initial);
    setDirty(false);
  }

  const change = (fn: (rs: Row[]) => Row[]) => {
    setRows(fn);
    setDirty(true);
  };
  const update = (i: number, patch: Partial<Row>) => change((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const preview = pasteText ? parsePartRows(pasteText) : [];

  const text = (i: number, key: "part_no" | "name" | "material" | "spec", label: string) => (
    <td className="px-1 py-1">
      <input aria-label={`${label} ${i + 1}`} className={cell} value={rows[i][key]} disabled={!editable} onChange={(e) => update(i, { [key]: e.target.value })} />
    </td>
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("mold_id", moldId);
        fd.set("rows", JSON.stringify(rows.map((r) => ({ ...r, id: r.id ?? "" }))));
        startTransition(() => action(fd));
      }}
    >
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => change((rs) => [...rs, blank()])}>
            <Plus className="h-4 w-4" /> {t("common.addRow")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setPasteOpen((o) => !o)} aria-expanded={pasteOpen}>
            <ClipboardPaste className="h-4 w-4" /> {t("common.excelPaste")}
          </Button>
          {picked.length > 0 && !dirty ? (
            <Link href={`/procurement/new?mold=${moldId}&parts=${picked.join(",")}`} className={buttonClass("primary")}>
              {t("molds.parts.orderSelected", { n: picked.length })}
            </Link>
          ) : (
            <Button type="button" variant="secondary" disabled title={dirty ? t("molds.parts.saveFirst") : t("molds.parts.selectRow")}>
              {t("molds.parts.orderSelected", { n: picked.length })}
            </Button>
          )}
        </div>
      )}

      {pasteOpen && (
        <div className="space-y-2 rounded-lg border border-brand-100 bg-brand-50 p-4">
          <p className="font-semibold">{t("molds.parts.pasteTitle")}</p>
          <p className="text-sm text-slate-600">{t("molds.parts.pasteHelp")}</p>
          <textarea
            aria-label={t("molds.parts.pasteTitle")}
            rows={6}
            className={cx(inputClass, "py-2 font-mono text-sm")}
            placeholder={t("common.pasteHere")}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={preview.length === 0}
              onClick={() => {
                // 빈 줄(부품명 없음)만 있는 표라면 그 줄은 버리고 붙인다
                change((rs) => [...rs.filter((r) => r.name.trim() !== "" || r.id), ...preview.map((p) => ({ ...p, status: "waiting" as PartStatus }))]);
                setPasteText("");
                setPasteOpen(false);
              }}
            >
              {t("molds.parts.pasteApply", { n: preview.length })}
            </Button>
            <span className="text-sm text-slate-600">{pasteText ? (preview.length ? t("molds.parts.pastePreview", { n: preview.length }) : t("molds.parts.pasteNone")) : ""}</span>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[920px] text-[15px]">
          <thead className="bg-slate-50 text-left text-sm text-slate-600">
            <tr>
              {editable && <th className="w-10 px-2 py-2" aria-label={t("molds.parts.selectRow")} />}
              <th className="w-10 px-2 py-2 text-right font-semibold">#</th>
              <th className="w-36 px-3 py-2 font-semibold">{t("molds.parts.partNo")}</th>
              <th className="px-3 py-2 font-semibold">{t("molds.parts.name")}</th>
              <th className="w-32 px-3 py-2 font-semibold">{t("molds.parts.material")}</th>
              <th className="w-40 px-3 py-2 font-semibold">{t("molds.parts.spec")}</th>
              <th className="w-24 px-3 py-2 text-right font-semibold">{t("molds.parts.qty")}</th>
              <th className="w-28 px-3 py-2 font-semibold">{t("molds.parts.source")}</th>
              <th className="w-28 px-3 py-2 font-semibold">{t("molds.parts.status")}</th>
              {editable && <th className="w-12" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-slate-500">
                  {t("molds.parts.empty")}
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r.id ?? `new-${i}`} className="border-t border-slate-100">
                {editable && (
                  <td className="px-2 py-1 text-center">
                    {r.id && (
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        aria-label={`${t("molds.parts.selectRow")} ${i + 1}`}
                        checked={picked.includes(r.id)}
                        onChange={(e) => setPicked((ps) => (e.target.checked ? [...ps, r.id!] : ps.filter((x) => x !== r.id)))}
                      />
                    )}
                  </td>
                )}
                <td className="px-2 py-1 text-right text-sm text-slate-400 num">{i + 1}</td>
                {text(i, "part_no", t("molds.parts.partNo"))}
                {text(i, "name", t("molds.parts.name"))}
                {text(i, "material", t("molds.parts.material"))}
                {text(i, "spec", t("molds.parts.spec"))}
                <td className="px-1 py-1">
                  <input
                    aria-label={`${t("molds.parts.qty")} ${i + 1}`}
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    className={cx(cell, "text-right num")}
                    value={r.qty}
                    disabled={!editable}
                    onChange={(e) => update(i, { qty: e.target.value === "" ? "" : Number(e.target.value) })}
                  />
                </td>
                <td className="px-1 py-1">
                  <select aria-label={`${t("molds.parts.source")} ${i + 1}`} className={cell} value={r.source} disabled={!editable} onChange={(e) => update(i, { source: e.target.value as PartSource })}>
                    {PART_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {t(`enums.partSource.${s}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1 py-1">
                  <select aria-label={`${t("molds.parts.status")} ${i + 1}`} className={cell} value={r.status} disabled={!editable} onChange={(e) => update(i, { status: e.target.value as PartStatus })}>
                    {PART_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`enums.partStatus.${s}`)}
                      </option>
                    ))}
                  </select>
                </td>
                {editable && (
                  <td className="px-1 py-1 text-center">
                    <Button type="button" variant="ghost" aria-label={`${t("common.delete")} ${i + 1}`} onClick={() => change((rs) => rs.filter((_, idx) => idx !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? t("common.saving") : t("common.save")}
          </Button>
          <span className="text-sm text-slate-500">{t("molds.parts.count", { n: rows.filter((r) => r.name.trim()).length })}</span>
          {dirty && !pending && <span className="text-sm font-medium text-warn">{t("molds.parts.unsaved")}</span>}
        </div>
      )}
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && !dirty && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
