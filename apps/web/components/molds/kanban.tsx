"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { SignalDot } from "@/components/status";
import { Alert, cx } from "@/components/ui";
import { setMoldField } from "@/lib/actions/molds";
import type { MoldRow } from "@/lib/data/molds";
import { t } from "@/lib/i18n";
import { MOLD_STATUSES, type MoldStatus } from "@/lib/types";

/** S30 칸반: 열 = 상태. 카드를 끌어 다른 열에 놓으면 상태가 바뀐다 */
export function MoldKanban({ molds, editable, today }: { molds: MoldRow[]; editable: boolean; today: string }) {
  const [items, moveItem] = useOptimistic(molds, (state, { id, status }: { id: string; status: MoldStatus }) =>
    state.map((m) => (m.id === id ? { ...m, status } : m)),
  );
  const [, startTransition] = useTransition();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<MoldStatus | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const drop = (status: MoldStatus) => {
    const id = dragId;
    setDragId(null);
    setOverCol(null);
    const m = items.find((x) => x.id === id);
    if (!id || !m || m.status === status) return;
    startTransition(async () => {
      moveItem({ id, status });
      const res = await setMoldField(id, { status });
      setMsg(
        res.error
          ? { tone: "bad", text: res.error }
          : { tone: "ok", text: t("molds.statusChanged", { no: m.mold_no, status: t(`enums.moldStatus.${status}`) }) },
      );
    });
  };

  return (
    <div className="space-y-3">
      {editable && <p className="text-sm text-slate-600">{t("molds.kanbanHelp")}</p>}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {MOLD_STATUSES.map((s) => {
          const col = items.filter((m) => m.status === s);
          return (
            <section
              key={s}
              aria-label={t(`enums.moldStatus.${s}`)}
              data-status={s}
              onDragOver={(e) => {
                if (!editable) return;
                e.preventDefault();
                setOverCol(s);
              }}
              onDragLeave={() => setOverCol((c) => (c === s ? null : c))}
              onDrop={(e) => {
                e.preventDefault();
                if (editable) drop(s);
              }}
              className={cx("flex w-60 shrink-0 flex-col rounded-xl border bg-slate-100/70 p-2", overCol === s ? "border-brand-500 bg-brand-50" : "border-slate-200")}
            >
              <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-bold text-slate-700">
                {t(`enums.moldStatus.${s}`)} <span className="rounded-full bg-white px-2 text-xs text-slate-500 num">{col.length}</span>
              </h3>
              <div className="flex min-h-24 flex-col gap-2">
                {col.map((m) => (
                  <article
                    key={m.id}
                    draggable={editable}
                    onDragStart={(e) => {
                      setDragId(m.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", m.id);
                    }}
                    onDragEnd={() => setDragId(null)}
                    data-mold={m.mold_no}
                    className={cx("rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm", editable && "cursor-grab active:cursor-grabbing", dragId === m.id && "opacity-50")}
                  >
                    <div className="flex items-center gap-2">
                      <SignalDot signal={m.signal} />
                      <Link href={`/molds/${m.id}`} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                        {m.mold_no}
                      </Link>
                      <span className="ml-auto text-xs text-slate-500">{m.op_no}</span>
                    </div>
                    <p className="mt-1 truncate text-sm font-medium" title={m.name}>
                      {m.name}
                    </p>
                    <p className="mt-0.5 flex justify-between text-xs text-slate-500">
                      <span className="truncate">{m.order?.customer ?? ""}</span>
                      <span className={cx("num", m.due_date && m.due_date < today && "font-semibold text-bad")}>{m.due_date?.slice(5).replace("-", "/") ?? ""}</span>
                    </p>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
