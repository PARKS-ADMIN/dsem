"use client";
import { Download, ExternalLink, Loader2, Search, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass, cx } from "@/components/ui";
import { getRecentQuestions, setAiFeedback } from "@/lib/actions/ai";
import { t } from "@/lib/i18n";

type Cell = string | number | null;
interface Result {
  id: string | null;
  mode: "ai" | "fallback" | "denied" | "clarify" | "error";
  answer: string;
  conditions: { label: string; value: string }[];
  table: { columns: string[]; rows: Cell[][]; links: (string | null)[]; total: number } | null;
  openLink: string | null;
  clarify: { label: string; options: string[] } | null;
  notice: string | null;
}

const SHOW_ROWS = 50;
const fmt = (v: Cell) => (typeof v === "number" ? v.toLocaleString("ko-KR") : (v ?? ""));

function downloadCsv(table: NonNullable<Result["table"]>) {
  const esc = (v: Cell) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [table.columns, ...table.rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${t("ai.csvName")}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** S95 AI 검색 — 상단 검색창 + Ctrl+K 로 어느 화면에서든 연다 */
export function AiSearch({ placeholder, examples }: { placeholder: string; examples: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [vote, setVote] = useState<1 | -1 | null>(null);
  const [hint, setHint] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const show = useCallback(() => {
    setOpen(true);
    getRecentQuestions().then(setRecent, () => setRecent([]));
    setTimeout(() => input.current?.focus(), 0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) setOpen(false);
        else show();
      } else if (e.key === "Escape" && open) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, show]);

  // 예시 문구가 바뀌며 보인다
  useEffect(() => {
    if (!open || q) return;
    const id = setInterval(() => setHint((h) => (h + 1) % Math.max(1, examples.length)), 3000);
    return () => clearInterval(id);
  }, [open, q, examples.length]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setQ(text);
    setBusy(true);
    setError(null);
    setRes(null);
    setVote(null);
    try {
      const r = await fetch("/api/ai/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: text }) });
      const j = await r.json();
      if (!r.ok) setError(j.error ?? t("common.error"));
      else {
        setRes(j as Result);
        setRecent((list) => [text, ...list.filter((x) => x !== text)].slice(0, 10));
      }
    } catch {
      setError(t("ai.unavailable"));
    } finally {
      setBusy(false);
    }
  }

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  async function feedback(v: 1 | -1) {
    if (!res?.id) return;
    const next = vote === v ? null : v;
    setVote(next);
    await setAiFeedback(res.id, next);
  }

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="mx-auto hidden min-h-11 w-full max-w-xl items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-left text-[15px] text-slate-500 hover:border-brand-300 hover:bg-white lg:flex"
        data-testid="ai-open"
      >
        <Search className="h-4 w-4" aria-hidden />
        <span className="truncate">{placeholder}</span>
        <kbd className="ml-auto rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">Ctrl+K</kbd>
      </button>
      <button type="button" onClick={show} className="rounded-lg p-2.5 hover:bg-slate-100 lg:hidden" aria-label={placeholder}>
        <Search className="h-5 w-5" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-2 pt-[6vh] sm:p-6 sm:pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={t("ai.title")} className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" data-testid="ai-panel">
            <form
              className="flex items-center gap-2 border-b border-slate-200 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                ask(q);
              }}
            >
              <Search className="ml-1 h-5 w-5 shrink-0 text-slate-400" aria-hidden />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={examples[hint] ? t("ai.placeholderEx", { ex: examples[hint] }) : placeholder}
                aria-label={t("ai.title")}
                maxLength={500}
                className="min-h-11 flex-1 bg-transparent text-[17px] outline-none placeholder:text-slate-400"
                data-testid="ai-input"
              />
              <button type="submit" disabled={busy || !q.trim()} className={buttonClass("primary")} data-testid="ai-submit">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {t("ai.search")}
              </button>
              <button
                type="button"
                className={buttonClass("ghost")}
                onClick={() => {
                  setQ("");
                  setRes(null);
                  setError(null);
                  input.current?.focus();
                }}
              >
                {t("ai.clear")}
              </button>
              <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setOpen(false)} aria-label={t("ai.close")}>
                <X className="h-5 w-5" />
              </button>
            </form>

            <div className="overflow-y-auto p-4" aria-live="polite">
              {busy && (
                <p className="flex items-center gap-2 py-6 text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin" /> {t("ai.thinking")}
                </p>
              )}
              {error && <p className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}

              {!busy && !res && !error && (
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-sm font-semibold text-slate-500">{t("ai.examples")}</p>
                    <div className="flex flex-wrap gap-2">
                      {examples.map((ex) => (
                        <button key={ex} type="button" onClick={() => ask(ex)} className="rounded-full border border-slate-300 px-3 py-1.5 text-[15px] hover:border-brand-400 hover:bg-brand-50" data-testid="ai-example">
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                  {recent.length > 0 && (
                    <div>
                      <p className="mb-2 text-sm font-semibold text-slate-500">{t("ai.recent")}</p>
                      <ul className="divide-y divide-slate-100" data-testid="ai-recent">
                        {recent.map((r) => (
                          <li key={r}>
                            <button type="button" onClick={() => ask(r)} className="w-full px-1 py-2 text-left text-[15px] hover:bg-slate-50">
                              {r}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {!busy && res && (
                <div className="space-y-3" data-testid="ai-result" data-mode={res.mode}>
                  {res.notice && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="ai-notice">{res.notice}</p>}
                  <p className={cx("whitespace-pre-line text-[16px] leading-relaxed", res.mode === "denied" && "font-semibold text-bad")} data-testid="ai-answer">
                    {res.answer}
                  </p>

                  {res.clarify && (
                    <div data-testid="ai-clarify">
                      <div className="flex flex-wrap gap-2">
                        {res.clarify.options.map((o) => (
                          <button
                            key={o}
                            type="button"
                            onClick={() => ask(`${q.replace(/\s*\([^()]*:[^()]*\)\s*$/, "")} (${res.clarify!.label}: ${o})`)}
                            className="rounded-full border border-brand-300 bg-brand-50 px-3 py-1.5 font-semibold text-brand-700 hover:bg-brand-100"
                            data-testid="ai-clarify-option"
                          >
                            {o}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {res.conditions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5" data-testid="ai-conditions">
                      <span className="text-sm font-semibold text-slate-500">{res.mode === "fallback" ? t("ai.conditionsFallback") : t("ai.conditions")}</span>
                      {res.conditions.map((c) => (
                        <span key={`${c.label}=${c.value}`} className="rounded-full bg-slate-100 px-2.5 py-1 text-sm text-slate-700">
                          {c.label} = <b>{c.value}</b>
                        </span>
                      ))}
                    </div>
                  )}

                  {res.table && res.table.rows.length > 0 && (
                    <div>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-sm" data-testid="ai-table">
                          <thead className="bg-slate-50 text-left text-slate-600">
                            <tr>
                              {res.table.columns.map((c) => (
                                <th key={c} className="whitespace-nowrap px-2.5 py-2 font-semibold">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {res.table.rows.slice(0, SHOW_ROWS).map((r, i) => {
                              const link = res.table!.links[i];
                              return (
                                <tr
                                  key={i}
                                  className={cx("border-t border-slate-100", link && "cursor-pointer hover:bg-brand-50/60")}
                                  onClick={link ? () => go(link) : undefined}
                                  data-testid="ai-row"
                                >
                                  {r.map((v, j) => (
                                    <td key={j} className={cx("whitespace-nowrap px-2.5 py-1.5", typeof v === "number" && "text-right num")}>
                                      {fmt(v)}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <p className="mt-1 text-xs text-slate-500" data-testid="ai-count">
                        {res.table.total > SHOW_ROWS ? t("ai.countMore", { n: res.table.total, shown: SHOW_ROWS }) : t("ai.count", { n: res.table.total })}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {res.openLink && (
                      <button type="button" className={buttonClass("primary")} onClick={() => go(res.openLink!)} data-testid="ai-open-link">
                        <ExternalLink className="h-4 w-4" /> {t("ai.openScreen")}
                      </button>
                    )}
                    {res.table && res.table.rows.length > 0 && (
                      <button type="button" className={buttonClass("secondary")} onClick={() => downloadCsv(res.table!)} data-testid="ai-csv">
                        <Download className="h-4 w-4" /> {t("common.excelDownload")}
                      </button>
                    )}
                    {res.id && res.mode !== "clarify" && (
                      <span className="ml-auto flex items-center gap-1 text-sm text-slate-500">
                        {t("ai.helpful")}
                        <button type="button" onClick={() => feedback(1)} aria-pressed={vote === 1} aria-label={t("ai.good")} className={cx("rounded-lg p-2 hover:bg-slate-100", vote === 1 && "bg-brand-50 text-brand-700")} data-testid="ai-good">
                          <ThumbsUp className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => feedback(-1)} aria-pressed={vote === -1} aria-label={t("ai.bad")} className={cx("rounded-lg p-2 hover:bg-slate-100", vote === -1 && "bg-red-50 text-bad")} data-testid="ai-bad">
                          <ThumbsDown className="h-4 w-4" />
                        </button>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
