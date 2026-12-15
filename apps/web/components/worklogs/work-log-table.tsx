"use client";
import type { Anomaly } from "@mes/core";
import { Camera, Check, FileDown, Plus, Printer, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { Alert, Badge, Button, buttonClass, cx } from "@/components/ui";
import { approveWorkLogs, createWorkLog, loadLogDetail, updateWorkLog } from "@/lib/actions/worklogs";
import type { LogDetail, WorkLogRow } from "@/lib/data/worklogs";
import { fromKstInput, hoursText, kstTime, toKstInput } from "@/lib/format";
import { t } from "@/lib/i18n";

type Option = { id: string; name: string };
export type GroupBy = "worker" | "equipment" | "mold";

interface Props {
  rows: WorkLogRow[];
  date: string | null;
  groupBy: GroupBy;
  editable: boolean;
  workers: Option[];
  equipment: Option[];
  defectTypes: Option[];
  entry: { molds: { id: string; label: string }[]; tasks: { id: string; moldId: string; label: string; equipmentId: string | null }[] } | null;
  exportHref?: string;
  printHref?: string;
}

const anomalyTone: Record<Anomaly, string> = {
  missing_end: "bg-bad text-white",
  over_12h: "bg-bad text-white",
  overlap: "bg-bad text-white",
  time_edited: "bg-red-100 text-bad",
};

export function AnomalyBadges({ list }: { list: Anomaly[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.map((a) => (
        <span key={a} className={cx("rounded px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap", anomalyTone[a])}>
          {t(`workLogs.anomaly.${a}`)}
        </span>
      ))}
    </span>
  );
}

/** S43 작업일보 표 (금형 '작업실적' 탭에서도 씀) */
export function WorkLogTable(p: Props) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const open = p.rows.find((r) => r.id === openId) ?? null;

  const keyOf = (r: WorkLogRow) => (p.groupBy === "worker" ? r.workerId : p.groupBy === "equipment" ? (r.equipmentId ?? "") : r.moldId);
  const labelOf = (r: WorkLogRow) =>
    p.groupBy === "worker" ? r.workerName : p.groupBy === "equipment" ? (r.equipmentName ?? t("shop.noEquipment")) : r.moldNo;
  const groups = new Map<string, { label: string; rows: WorkLogRow[] }>();
  for (const r of [...p.rows].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) {
    const g = groups.get(keyOf(r)) ?? { label: labelOf(r), rows: [] };
    g.rows.push(r);
    groups.set(keyOf(r), g);
  }
  const sorted = [...groups.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label, "ko"));
  const sum = (rows: WorkLogRow[]) => rows.reduce((s, r) => s + (r.workMinutes ?? 0), 0);
  const total = sum(p.rows);
  const defects = p.rows.filter((r) => r.result === "defect").length;
  const anomalyCount = p.rows.filter((r) => r.anomalies.some((a) => a !== "time_edited")).length;
  const byWorker = new Map<string, { name: string; minutes: number }>();
  for (const r of p.rows) {
    const w = byWorker.get(r.workerId) ?? { name: r.workerName, minutes: 0 };
    w.minutes += r.workMinutes ?? 0;
    byWorker.set(r.workerId, w);
  }

  function approve() {
    setNote(null);
    start(async () => {
      const r = await approveWorkLogs([...checked]);
      if (r.error) setNote({ tone: "bad", text: r.error });
      else {
        setChecked(new Set());
        setNote({ tone: "ok", text: r.message ?? "" });
      }
    });
  }

  const cols = p.date ? 16 : 17;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {p.editable && p.entry && (
          <Button type="button" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <Plus className="h-4 w-4" /> {t("workLogs.proxyEntry")}
          </Button>
        )}
        {p.editable && (
          <Button type="button" variant="secondary" disabled={checked.size === 0 || pending} onClick={approve}>
            <Check className="h-4 w-4" /> {t("workLogs.approveSelected", { n: checked.size })}
          </Button>
        )}
        <div className="ml-auto flex gap-2">
          {p.exportHref && (
            <a href={p.exportHref} className={buttonClass("secondary")}>
              <FileDown className="h-4 w-4" /> {t("common.excelDownload")}
            </a>
          )}
          {p.printHref && (
            <Link href={p.printHref} target="_blank" className={buttonClass("secondary")}>
              <Printer className="h-4 w-4" /> {t("workLogs.print")}
            </Link>
          )}
        </div>
      </div>
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
      {adding && p.entry && (
        <EntryForm
          date={p.date}
          entry={p.entry}
          workers={p.workers}
          equipment={p.equipment}
          defectTypes={p.defectTypes}
          onDone={(msg) => {
            setAdding(false);
            setNote({ tone: "ok", text: msg });
          }}
        />
      )}

      <div className="grid gap-4 2xl:grid-cols-[1fr_380px]">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[1100px] text-sm" aria-label={t("nav.workLogs")}>
            <thead className="bg-slate-50 text-left text-xs whitespace-nowrap text-slate-600">
              <tr>
                {p.editable && (
                  <th className="w-8 px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={t("workLogs.selectAll")}
                      checked={checked.size > 0 && checked.size === p.rows.filter((r) => r.endedAt && !r.approvedAt).length}
                      onChange={(e) => setChecked(e.target.checked ? new Set(p.rows.filter((r) => r.endedAt && !r.approvedAt).map((r) => r.id)) : new Set())}
                    />
                  </th>
                )}
                {!p.date && <th className="px-2 py-2">{t("workLogs.date")}</th>}
                <th className="px-2 py-2">{t("dispatch.worker")}</th>
                <th className="px-2 py-2">{t("molds.moldNo")}</th>
                <th className="px-2 py-2">{t("molds.tasks.part")}</th>
                <th className="px-2 py-2">{t("templates.process")}</th>
                <th className="px-2 py-2">{t("molds.tasks.equipment")}</th>
                <th className="px-2 py-2">{t("shop.finish.startAt")}</th>
                <th className="px-2 py-2">{t("shop.finish.endAt")}</th>
                <th className="px-2 py-2 text-right">{t("workLogs.hours")}</th>
                <th className="px-2 py-2">{t("shop.finish.result")}</th>
                <th className="px-2 py-2">{t("shop.finish.defectType")}</th>
                <th className="px-2 py-2">{t("shop.finish.inspection")}</th>
                <th className="px-2 py-2">{t("shop.finish.memo")}</th>
                <th className="px-2 py-2" aria-label={t("workLogs.photos")}>
                  <Camera className="h-4 w-4" />
                </th>
                <th className="px-2 py-2">{t("workLogs.source")}</th>
                <th className="px-2 py-2">{t("workLogs.approval")}</th>
              </tr>
            </thead>
            <tbody>
              {p.rows.length === 0 && (
                <tr>
                  <td colSpan={cols + 1} className="p-8 text-center text-slate-500">
                    {t("workLogs.empty")}
                  </td>
                </tr>
              )}
              {sorted.map(([key, g]) => (
                <Fragment key={key || "none"}>
                  <tr className="bg-slate-100/70">
                    <td colSpan={cols + 1} className="px-2 py-1.5 text-sm font-bold">
                      {g.label}{" "}
                      <span className="font-normal text-slate-600">
                        · {t("workLogs.groupSum", { n: g.rows.length, h: hoursText(sum(g.rows)) })}
                      </span>
                    </td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr
                      key={r.id}
                      data-testid="log-row"
                      onClick={() => setOpenId(r.id)}
                      className={cx("cursor-pointer border-t border-slate-100 hover:bg-brand-50/50", openId === r.id && "bg-brand-50")}
                    >
                      {p.editable && (
                        <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={t("workLogs.selectRow", { name: r.workerName, time: kstTime(r.startedAt) })}
                            disabled={!r.endedAt || Boolean(r.approvedAt)}
                            checked={checked.has(r.id)}
                            onChange={(e) =>
                              setChecked((s) => {
                                const n = new Set(s);
                                if (e.target.checked) n.add(r.id);
                                else n.delete(r.id);
                                return n;
                              })
                            }
                          />
                        </td>
                      )}
                      {!p.date && <td className="px-2 py-1.5 whitespace-nowrap">{toKstInput(r.startedAt).slice(5, 10).replace("-", "/")}</td>}
                      <td className="px-2 py-1.5 font-semibold whitespace-nowrap">{r.workerName}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.moldNo}</td>
                      <td className="max-w-32 truncate px-2 py-1.5">{r.partName}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.processName}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.equipmentName}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap num">{kstTime(r.startedAt, p.date ?? toKstInput(r.startedAt).slice(0, 10))}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap num">
                        {r.endedAt ? kstTime(r.endedAt, toKstInput(r.startedAt).slice(0, 10)) : <span className="text-brand-700">{t("workLogs.running")}</span>}
                        {r.anomalies.length > 0 && (
                          <div className="mt-0.5">
                            <AnomalyBadges list={r.anomalies} />
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right num">{r.workMinutes === null ? "–" : hoursText(r.workMinutes)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {r.result ? <Badge tone={r.result === "done" ? "ok" : r.result === "defect" ? "bad" : "info"}>{t(`shop.finish.results.${r.result}`)}</Badge> : ""}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.defectName}</td>
                      <td className="px-2 py-1.5 num">{r.inspectionValues.join(", ")}</td>
                      <td className="max-w-40 truncate px-2 py-1.5" title={r.note ?? ""}>
                        {r.note}
                      </td>
                      <td className="px-2 py-1.5">{r.photoCount > 0 ? <span className="inline-flex items-center gap-0.5 text-brand-700"><Camera className="h-3.5 w-3.5" />{r.photoCount}</span> : ""}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{t(`workLogs.sources.${r.source}`)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.approvedAt ? <Badge tone="ok">{t("workLogs.approvedBadge")}</Badge> : ""}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {open && (
          <DetailPanel
            key={open.id}
            row={open}
            editable={p.editable}
            equipment={p.equipment}
            defectTypes={p.defectTypes}
            onClose={() => setOpenId(null)}
          />
        )}
      </div>

      {p.rows.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm" aria-label={t("workLogs.summary")} data-testid="log-summary">
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span>
              {t("workLogs.totalHours")} <b className="num">{hoursText(total)}h</b>
            </span>
            <span>
              {t("workLogs.defects")} <b className="num">{defects}</b>
            </span>
            <span>
              {t("workLogs.anomalies")} <b className={cx("num", anomalyCount > 0 && "text-bad")}>{anomalyCount}</b>
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...byWorker.values()].map((w) => (
              <span key={w.name} className="rounded-full bg-slate-100 px-3 py-1">
                {w.name} <b className="num">{hoursText(w.minutes)}h</b>
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const field = "min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-[15px]";

function EntryForm({
  date,
  entry,
  workers,
  equipment,
  defectTypes,
  onDone,
}: {
  date: string | null;
  entry: NonNullable<Props["entry"]>;
  workers: Option[];
  equipment: Option[];
  defectTypes: Option[];
  onDone: (msg: string) => void;
}) {
  const [d] = useState(() => date ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10));
  const [workerId, setWorkerId] = useState("");
  const [moldId, setMoldId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [equipId, setEquipId] = useState("");
  const [startText, setStartText] = useState(`${d}T08:30`);
  const [endText, setEndText] = useState(`${d}T17:30`);
  const [result, setResult] = useState<"" | "done" | "partial" | "defect">("partial");
  const [defect, setDefect] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tasks = entry.tasks.filter((x) => x.moldId === moldId);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const s = fromKstInput(startText);
    if (!workerId || !taskId || !s) return setError(t("common.inputCheck"));
    const en = endText ? fromKstInput(endText) : null;
    start(async () => {
      const r = await createWorkLog({
        taskId,
        workerId,
        equipmentId: equipId || null,
        start: s,
        end: en,
        result: en ? (result || null) : null,
        defectTypeId: defect || null,
        note: memo,
      });
      if (r.error) setError(r.error);
      else onDone(r.message ?? "");
    });
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-brand-200 bg-brand-50/40 p-4" aria-label={t("workLogs.proxyEntry")}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("dispatch.worker")} *</span>
          <select className={field} value={workerId} onChange={(e) => setWorkerId(e.target.value)} aria-label={t("workLogs.entry.worker")}>
            <option value="">—</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("molds.moldNo")} *</span>
          <select
            className={field}
            value={moldId}
            aria-label={t("workLogs.entry.mold")}
            onChange={(e) => {
              setMoldId(e.target.value);
              setTaskId("");
            }}
          >
            <option value="">—</option>
            {entry.molds.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("templates.process")} *</span>
          <select
            className={field}
            value={taskId}
            aria-label={t("workLogs.entry.task")}
            onChange={(e) => {
              setTaskId(e.target.value);
              const tk = entry.tasks.find((x) => x.id === e.target.value);
              if (tk?.equipmentId) setEquipId(tk.equipmentId);
            }}
          >
            <option value="">—</option>
            {tasks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("molds.tasks.equipment")}</span>
          <select className={field} value={equipId} onChange={(e) => setEquipId(e.target.value)} aria-label={t("workLogs.entry.equipment")}>
            <option value="">{t("shop.noEquipment")}</option>
            {equipment.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("shop.finish.startAt")} *</span>
          <input type="datetime-local" className={field} value={startText} onChange={(e) => setStartText(e.target.value)} aria-label={t("workLogs.entry.start")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("shop.finish.endAt")}</span>
          <input type="datetime-local" className={field} value={endText} onChange={(e) => setEndText(e.target.value)} aria-label={t("workLogs.entry.end")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("shop.finish.result")}</span>
          <select className={field} value={result} onChange={(e) => setResult(e.target.value as typeof result)} aria-label={t("workLogs.entry.result")}>
            {(["done", "partial", "defect"] as const).map((r) => (
              <option key={r} value={r}>
                {t(`shop.finish.results.${r}`)}
              </option>
            ))}
          </select>
        </label>
        {result === "defect" && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold">{t("shop.finish.defectType")} *</span>
            <select className={field} value={defect} onChange={(e) => setDefect(e.target.value)} aria-label={t("workLogs.entry.defect")}>
              <option value="">—</option>
              {defectTypes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block sm:col-span-2 lg:col-span-4">
          <span className="mb-1 block text-sm font-semibold">{t("shop.finish.memo")}</span>
          <input className={field} value={memo} onChange={(e) => setMemo(e.target.value)} aria-label={t("workLogs.entry.memo")} />
        </label>
      </div>
      <p className="mt-2 text-xs text-slate-500">{t("workLogs.entryHelp")}</p>
      {error && (
        <div className="mt-2">
          <Alert tone="bad">{error}</Alert>
        </div>
      )}
      <div className="mt-3">
        <Button type="submit" disabled={pending}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

function DetailPanel({
  row,
  editable,
  equipment,
  defectTypes,
  onClose,
}: {
  row: WorkLogRow;
  editable: boolean;
  equipment: Option[];
  defectTypes: Option[];
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<LogDetail | null>(null);
  const [startText, setStartText] = useState(toKstInput(row.startedAt));
  const [endText, setEndText] = useState(row.endedAt ? toKstInput(row.endedAt) : "");
  const [result, setResult] = useState<"" | "done" | "partial" | "defect">(row.result ?? "");
  const [defect, setDefect] = useState(row.defectTypeId ?? "");
  const [equipId, setEquipId] = useState(row.equipmentId ?? "");
  const [memo, setMemo] = useState(row.note ?? "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // 좁은 화면에서는 표 아래에 열리므로 보이게 내린다
    if (window.innerWidth < 1536) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  useEffect(() => {
    let alive = true;
    loadLogDetail(row.id).then((d) => alive && setDetail(d));
    return () => {
      alive = false;
    };
  }, [row.id]);

  const timeChanged = startText !== toKstInput(row.startedAt) || (row.endedAt ? endText !== toKstInput(row.endedAt) : false);

  function save() {
    setMsg(null);
    const s = fromKstInput(startText);
    if (!s) return setMsg({ tone: "bad", text: t("common.inputCheck") });
    const e = endText ? fromKstInput(endText) : null;
    start(async () => {
      const r = await updateWorkLog({
        id: row.id,
        start: s,
        end: e,
        result: e ? (result || null) : null,
        defectTypeId: defect || null,
        equipmentId: equipId || null,
        note: memo,
        reason,
      });
      setMsg(r.error ? { tone: "bad", text: r.error } : { tone: "ok", text: r.message ?? "" });
    });
  }

  return (
    <aside ref={ref} className="h-fit scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 2xl:sticky 2xl:top-4" aria-label={t("workLogs.detail")}>
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm text-slate-500">
            {row.workerName} · {t(`workLogs.sources.${row.source}`)}
          </div>
          <h2 className="truncate text-lg font-bold">
            {row.moldNo} · {row.processName}
          </h2>
          {row.anomalies.length > 0 && <AnomalyBadges list={row.anomalies} />}
          {row.editReason && <p className="mt-1 text-xs text-bad">{t("workLogs.editReasonWas", { reason: row.editReason })}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded p-1 hover:bg-slate-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="grid gap-2">
        <label className="block">
          <span className="mb-0.5 block text-xs font-semibold">{t("shop.finish.startAt")}</span>
          <input type="datetime-local" className={field} disabled={!editable} value={startText} onChange={(e) => setStartText(e.target.value)} aria-label={t("workLogs.entry.start")} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-xs font-semibold">{t("shop.finish.endAt")}</span>
          <input type="datetime-local" className={field} disabled={!editable} value={endText} onChange={(e) => setEndText(e.target.value)} aria-label={t("workLogs.entry.end")} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-0.5 block text-xs font-semibold">{t("shop.finish.result")}</span>
            <select className={field} disabled={!editable} value={result} onChange={(e) => setResult(e.target.value as typeof result)} aria-label={t("workLogs.entry.result")}>
              <option value="">—</option>
              {(["done", "partial", "defect"] as const).map((r) => (
                <option key={r} value={r}>
                  {t(`shop.finish.results.${r}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-0.5 block text-xs font-semibold">{t("molds.tasks.equipment")}</span>
            <select className={field} disabled={!editable} value={equipId} onChange={(e) => setEquipId(e.target.value)} aria-label={t("workLogs.entry.equipment")}>
              <option value="">{t("shop.noEquipment")}</option>
              {equipment.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {result === "defect" && (
          <label className="block">
            <span className="mb-0.5 block text-xs font-semibold">{t("shop.finish.defectType")}</span>
            <select className={field} disabled={!editable} value={defect} onChange={(e) => setDefect(e.target.value)} aria-label={t("workLogs.entry.defect")}>
              <option value="">—</option>
              {defectTypes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="mb-0.5 block text-xs font-semibold">{t("shop.finish.memo")}</span>
          <textarea className={cx(field, "py-1")} rows={2} disabled={!editable} value={memo} onChange={(e) => setMemo(e.target.value)} aria-label={t("workLogs.entry.memo")} />
        </label>
        {editable && timeChanged && (
          <label className="block">
            <span className="mb-0.5 block text-xs font-semibold text-bad">{t("shop.finish.editReason")} *</span>
            <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={t("shop.finish.editReason")} />
          </label>
        )}
        {row.inspectionValues.length > 0 && (
          <p className="text-sm">
            {t("shop.finish.inspection")}: <span className="num">{row.inspectionValues.join(", ")}</span>
          </p>
        )}
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {editable && (
          <Button type="button" onClick={save} disabled={pending}>
            {t("common.save")}
          </Button>
        )}
      </div>

      <h3 className="mt-4 mb-1 text-sm font-bold">{t("workLogs.photos")}</h3>
      {!detail ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : detail.photos.length === 0 ? (
        <p className="text-sm text-slate-500">{t("common.none")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2" data-testid="detail-photos">
          {detail.photos.map((ph) => (
            <li key={ph.path}>
              <a href={ph.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.url} alt="" className="h-20 w-full rounded object-cover" />
              </a>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 mb-1 text-sm font-bold">{t("workLogs.history")}</h3>
      {detail && (
        <ul className="space-y-1 text-xs text-slate-600">
          {detail.history.map((h, i) => (
            <li key={i}>
              {new Date(h.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })} ·{" "}
              {h.who || t("workLogs.byShop")} · {t(`workLogs.actions.${h.action}`)}
              {h.action === "update" && h.fields.length > 0 ? ` (${h.fields.map((f) => t(`workLogs.fields.${f}`)).join(", ")})` : ""}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
