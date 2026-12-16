"use client";
import { backSchedule, type WorkCalendar } from "@mes/core";
import { ArrowDown, ArrowUp, CalendarClock, Plus, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState, useTransition, type ReactNode } from "react";
import { Alert, Button, Select, buttonClass, cx } from "@/components/ui";
import { applyPlan, planFromTemplate, saveTasks, type PlanPreview, type TaskInput } from "@/lib/actions/tasks";
import type { TaskRow, EquipmentOption } from "@/lib/data/tasks";
import type { ProcessOption } from "@/lib/data/templates";
import { t } from "@/lib/i18n";
import { TASK_STATUSES, type ActionState, type TaskStatus } from "@/lib/types";
import { TaskGantt } from "./task-gantt";

const cell =
  "block w-full min-h-10 rounded-md border border-transparent bg-transparent px-2 text-[15px] hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none disabled:hover:border-transparent disabled:text-slate-500";

interface Row {
  id: string;
  process_id: string;
  part_id: string;
  equipment_id: string;
  assignee_worker_id: string;
  planned_start: string;
  planned_end: string;
  hours: number | "";
  status: TaskStatus;
  is_outsourced: boolean;
  note: string;
  actual_minutes: number;
  actual_start: string | null;
  actual_end: string | null;
}

let seq = 0;
const toRow = (r: TaskRow): Row => ({
  id: r.id,
  process_id: r.process_id,
  part_id: r.part_id ?? "",
  equipment_id: r.equipment_id ?? "",
  assignee_worker_id: r.assignee_worker_id ?? "",
  planned_start: r.planned_start ?? "",
  planned_end: r.planned_end ?? "",
  hours: r.planned_minutes === null ? "" : Math.round((r.planned_minutes / 60) * 10) / 10,
  status: r.status,
  is_outsourced: r.is_outsourced,
  note: r.note ?? "",
  actual_minutes: r.actual_minutes,
  actual_start: r.actual_start,
  actual_end: r.actual_end,
});
const toInput = (r: Row): TaskInput => ({
  id: r.id,
  process_id: r.process_id,
  part_id: r.part_id,
  equipment_id: r.equipment_id,
  assignee_worker_id: r.assignee_worker_id,
  planned_start: r.planned_start,
  planned_end: r.planned_end,
  planned_minutes: r.hours === "" ? "" : Math.round(Number(r.hours) * 60),
  status: r.status,
  is_outsourced: r.is_outsourced,
  note: r.note,
});
const hoursOf = (m: number) => Math.round((m / 60) * 10) / 10;
const OPEN: TaskStatus[] = ["waiting", "in_progress", "paused"];

/** S31 공정·일정 탭: 템플릿으로 공정 만들기(역산 배치 미리보기), 표 편집, 일정 다시 계산, 미니 간트 */
export function TasksEditor(props: {
  moldId: string;
  tasks: TaskRow[];
  processes: ProcessOption[];
  equipment: EquipmentOption[];
  workers: { id: string; name: string }[];
  parts: { id: string; label: string }[];
  templates: { id: string; name: string; die_type: string }[];
  defaultTemplateId: string;
  editable: boolean;
  calendar: WorkCalendar;
  due: string | null;
  today: string;
  bufferDays: number;
}) {
  const { moldId, tasks, processes, equipment, workers, parts, templates, editable, calendar, due, today, bufferDays } = props;
  const sig = JSON.stringify(tasks);
  const [base, setBase] = useState(sig);
  const [rows, setRows] = useState<Row[]>(() => tasks.map(toRow));
  const [dirty, setDirty] = useState(false);
  if (base !== sig) {
    setBase(sig);
    setRows(tasks.map(toRow));
    setDirty(false);
  }
  const [state, action, pending] = useActionState<ActionState, FormData>(saveTasks, {});
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "bad"; text: string } | null>(null);
  // [외주로 전환] 할 공정 (저장된 대기 공정만)
  const [picked, setPicked] = useState<string[]>([]);
  const canOutsource = (r: Row) => !r.id.startsWith("new-") && r.status === "waiting";

  // 템플릿 패널
  const [tplOpen, setTplOpen] = useState(tasks.length === 0 && editable);
  const [tplId, setTplId] = useState(props.defaultTemplateId);
  const [preview, setPreview] = useState<PlanPreview | null>(null);
  const [mode, setMode] = useState<"append" | "replace">("replace");
  const [busy, startBusy] = useTransition();

  const change = (fn: (rs: Row[]) => Row[]) => {
    setRows(fn);
    setDirty(true);
    setNote(null);
  };
  const update = (i: number, patch: Partial<Row>) => change((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    change((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const live = rows.filter((r) => r.status !== "cancelled");
  const plannedH = live.reduce((s, r) => s + (Number(r.hours) || 0), 0);
  const actualH = hoursOf(live.reduce((s, r) => s + r.actual_minutes, 0));

  /** [일정 다시 계산]: 아직 안 끝난 공정을 납기에서 다시 역산 (지났으면 오늘부터) */
  const reschedule = () => {
    if (!due) {
      setNote({ tone: "bad", text: t("molds.tasks.needDue") });
      return;
    }
    const open = rows.map((r, i) => ({ r, i })).filter(({ r }) => OPEN.includes(r.status));
    if (open.length === 0) return;
    const plan = backSchedule(
      open.map(({ r, i }) => ({ key: String(i), minutes: Math.round((Number(r.hours) || 0) * 60), gapDays: 0 })),
      due,
      today,
      calendar,
      bufferDays,
    );
    const byIndex = new Map(plan.steps.map((s) => [Number(s.key), s]));
    change((rs) => rs.map((r, i) => (byIndex.has(i) ? { ...r, planned_start: byIndex.get(i)!.start, planned_end: byIndex.get(i)!.end } : r)));
    setNote(
      plan.forward
        ? { tone: plan.late ? "bad" : "warn", text: t("molds.tasks.forwardWarn", { date: plan.finish ?? "" }) }
        : { tone: "ok", text: t("molds.tasks.rescheduled") },
    );
  };

  const procName = (id: string) => processes.find((p) => p.id === id)?.name ?? "";

  return (
    <div className="space-y-4">
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setTplOpen((o) => !o)} aria-expanded={tplOpen}>
            <Wand2 className="h-4 w-4" /> {t("molds.tasks.fromTemplate")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              change((rs) => [
                ...rs,
                {
                  id: `new-${++seq}`,
                  process_id: "",
                  part_id: "",
                  equipment_id: "",
                  assignee_worker_id: "",
                  planned_start: "",
                  planned_end: "",
                  hours: 8,
                  status: "waiting",
                  is_outsourced: false,
                  note: "",
                  actual_minutes: 0,
                  actual_start: null,
                  actual_end: null,
                },
              ])
            }
          >
            <Plus className="h-4 w-4" /> {t("molds.tasks.add")}
          </Button>
          <Button type="button" variant="secondary" onClick={reschedule} disabled={rows.length === 0}>
            <CalendarClock className="h-4 w-4" /> {t("molds.tasks.reschedule")}
          </Button>
          {picked.length > 0 && !dirty ? (
            <Link href={`/procurement/new?mold=${moldId}&tasks=${picked.join(",")}`} className={buttonClass("primary")}>
              {t("molds.tasks.toOutsource", { n: picked.length })}
            </Link>
          ) : (
            <Button type="button" variant="secondary" disabled title={dirty ? t("molds.parts.saveFirst") : t("molds.tasks.selectRow")}>
              {t("molds.tasks.toOutsource", { n: picked.length })}
            </Button>
          )}
        </div>
      )}

      {tplOpen && editable && (
        <div className="space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-4">
          <p className="font-semibold">{t("molds.tasks.fromTemplate")}</p>
          <p className="text-sm text-slate-600">{t("molds.tasks.templateHelp")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold text-slate-700">
              {t("templates.title")}
              <Select className="mt-1 w-56" value={tplId} onChange={(e) => { setTplId(e.target.value); setPreview(null); }}>
                {templates.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.name}
                  </option>
                ))}
              </Select>
            </label>
            {tasks.length > 0 && (
              <label className="text-sm font-semibold text-slate-700">
                {t("molds.tasks.mode")}
                <Select className="mt-1 w-56" value={mode} onChange={(e) => setMode(e.target.value as "append" | "replace")}>
                  <option value="replace">{t("molds.tasks.modeReplace")}</option>
                  <option value="append">{t("molds.tasks.modeAppend")}</option>
                </Select>
              </label>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={!tplId || busy}
              onClick={() => startBusy(async () => setPreview(await planFromTemplate(moldId, tplId)))}
            >
              {busy && !preview ? t("common.saving") : t("molds.tasks.preview")}
            </Button>
          </div>
          {preview?.error && <Alert tone="bad">{preview.error}</Alert>}
          {preview?.rows && (
            <>
              {preview.forward ? (
                <Alert tone={preview.late ? "bad" : "warn"}>{t("molds.tasks.forwardWarn", { date: preview.finish ?? "" })}</Alert>
              ) : (
                <Alert tone="ok">{t("molds.tasks.previewOk", { date: preview.finish ?? "" })}</Alert>
              )}
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full min-w-[560px] text-[15px]" data-testid="plan-preview">
                  <thead className="bg-slate-50 text-left text-sm text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">{t("templates.process")}</th>
                      <th className="px-3 py-2 font-semibold">{t("molds.tasks.equipment")}</th>
                      <th className="px-3 py-2 font-semibold">{t("molds.tasks.start")}</th>
                      <th className="px-3 py-2 font-semibold">{t("molds.tasks.end")}</th>
                      <th className="px-3 py-2 text-right font-semibold">{t("molds.tasks.plannedH")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.id} className="border-t border-slate-100">
                        <td className="px-3 py-1.5">
                          {r.processName} {r.is_outsourced && <span className="text-xs text-slate-500">({t("molds.tasks.outsourced")})</span>}
                        </td>
                        <td className="px-3 py-1.5">{equipment.find((e) => e.id === r.equipment_id)?.name ?? "–"}</td>
                        <td className="px-3 py-1.5 num">{r.planned_start}</td>
                        <td className="px-3 py-1.5 num">{r.planned_end}</td>
                        <td className="px-3 py-1.5 text-right num">{hoursOf(Number(r.planned_minutes) || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    startBusy(async () => {
                      const res = await applyPlan(moldId, rows.map(toInput), preview.rows!, tasks.length > 0 ? mode : "replace");
                      if (res.error) setNote({ tone: "bad", text: res.error });
                      else {
                        setPreview(null);
                        setTplOpen(false);
                        setNote({ tone: "ok", text: res.message ?? "" });
                      }
                    })
                  }
                >
                  {t("molds.tasks.apply")}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setPreview(null)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData();
          fd.set("mold_id", moldId);
          fd.set("rows", JSON.stringify(rows.map(toInput)));
          setNote(null);
          startTransition(() => action(fd));
        }}
      >
        {rows.length === 0 ? (
          <Alert tone="info">{t("molds.tasks.empty")}</Alert>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[1240px] text-[15px]">
              <thead className="bg-slate-50 text-left text-sm text-slate-600">
                <tr>
                  {editable && <th className="w-10 px-2 py-2" aria-label={t("molds.tasks.selectRow")} />}
                  <th className="w-10 px-2 py-2 font-semibold">#</th>
                  <th className="min-w-44 px-1 py-2 font-semibold">{t("templates.process")}</th>
                  <th className="min-w-32 px-1 py-2 font-semibold">{t("molds.tasks.part")}</th>
                  <th className="min-w-36 px-1 py-2 font-semibold">{t("molds.tasks.equipment")}</th>
                  <th className="min-w-28 px-1 py-2 font-semibold">{t("molds.tasks.assignee")}</th>
                  <th className="w-36 px-1 py-2 font-semibold">{t("molds.tasks.start")}</th>
                  <th className="w-36 px-1 py-2 font-semibold">{t("molds.tasks.end")}</th>
                  <th className="w-20 px-1 py-2 font-semibold">{t("molds.tasks.plannedH")}</th>
                  <th className="w-20 px-1 py-2 text-right font-semibold">{t("molds.tasks.actualH")}</th>
                  <th className="w-28 px-1 py-2 font-semibold">{t("molds.tasks.status")}</th>
                  <th className="w-14 px-1 py-2 font-semibold">{t("molds.tasks.outsourced")}</th>
                  {editable && <th className="w-36 px-1 py-2" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const n = i + 1;
                  const late = OPEN.includes(r.status) && r.planned_end !== "" && r.planned_end < today;
                  return (
                    <tr key={r.id} className={cx("border-t border-slate-100", r.status === "cancelled" && "bg-slate-50 text-slate-400", late && "bg-bad/5")}>
                      {editable && (
                        <td className="px-2 py-1 text-center">
                          {canOutsource(r) && (
                            <input
                              type="checkbox"
                              className="h-5 w-5"
                              aria-label={`${t("molds.tasks.selectRow")} ${n}`}
                              checked={picked.includes(r.id)}
                              onChange={(e) => setPicked((ps) => (e.target.checked ? [...ps, r.id] : ps.filter((x) => x !== r.id)))}
                            />
                          )}
                        </td>
                      )}
                      <td className="px-2 py-1 text-slate-500 num">{n}</td>
                      <td className="px-1 py-1">
                        <select
                          aria-label={`${t("templates.process")} ${n}`}
                          className={cell}
                          value={r.process_id}
                          disabled={!editable}
                          onChange={(e) => {
                            const p = processes.find((x) => x.id === e.target.value);
                            const eq = p?.default_equipment_type && !r.equipment_id ? equipment.find((x) => x.type === p.default_equipment_type)?.id : undefined;
                            update(i, { process_id: e.target.value, ...(eq ? { equipment_id: eq } : {}), ...(p && !r.process_id ? { is_outsourced: p.is_outsourced_default } : {}) });
                          }}
                        >
                          <option value="">{t("templates.selectProcess")}</option>
                          {processes.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                          {r.process_id && !processes.some((p) => p.id === r.process_id) && <option value={r.process_id}>{procName(r.process_id) || "?"}</option>}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        <select aria-label={`${t("molds.tasks.part")} ${n}`} className={cell} value={r.part_id} disabled={!editable} onChange={(e) => update(i, { part_id: e.target.value })}>
                          <option value="">{t("molds.tasks.wholeMold")}</option>
                          {parts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        <select
                          aria-label={`${t("molds.tasks.equipment")} ${n}`}
                          className={cell}
                          value={r.equipment_id}
                          disabled={!editable || r.is_outsourced}
                          onChange={(e) => update(i, { equipment_id: e.target.value })}
                        >
                          <option value="">{r.is_outsourced ? t("molds.tasks.outsourcedNoEquip") : t("templates.noEquip")}</option>
                          {equipment.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        <select
                          aria-label={`${t("molds.tasks.assignee")} ${n}`}
                          className={cell}
                          value={r.assignee_worker_id}
                          disabled={!editable || r.is_outsourced}
                          onChange={(e) => update(i, { assignee_worker_id: e.target.value })}
                        >
                          <option value="">{t("molds.tasks.noAssignee")}</option>
                          {workers.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        <input
                          type="date"
                          aria-label={`${t("molds.tasks.start")} ${n}`}
                          className={cell}
                          value={r.planned_start}
                          disabled={!editable}
                          onChange={(e) => update(i, { planned_start: e.target.value, ...(r.planned_end && e.target.value > r.planned_end ? { planned_end: e.target.value } : {}) })}
                        />
                      </td>
                      <td className="px-1 py-1">
                        <input
                          type="date"
                          aria-label={`${t("molds.tasks.end")} ${n}`}
                          className={cx(cell, late && "text-bad font-semibold")}
                          value={r.planned_end}
                          min={r.planned_start || undefined}
                          disabled={!editable}
                          onChange={(e) => update(i, { planned_end: e.target.value })}
                        />
                      </td>
                      <td className="px-1 py-1">
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          aria-label={`${t("molds.tasks.plannedH")} ${n}`}
                          className={cx(cell, "num")}
                          value={r.hours}
                          disabled={!editable}
                          onChange={(e) => update(i, { hours: e.target.value === "" ? "" : Number(e.target.value) })}
                        />
                      </td>
                      <td className="px-2 py-1 text-right num">{hoursOf(r.actual_minutes)}</td>
                      <td className="px-1 py-1">
                        <select aria-label={`${t("molds.tasks.status")} ${n}`} className={cell} value={r.status} disabled={!editable} onChange={(e) => update(i, { status: e.target.value as TaskStatus })}>
                          {TASK_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {t(`enums.taskStatus.${s}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${t("molds.tasks.outsourced")} ${n}`}
                          className="h-5 w-5 accent-brand-600"
                          checked={r.is_outsourced}
                          disabled={!editable}
                          onChange={(e) => update(i, { is_outsourced: e.target.checked, ...(e.target.checked ? { equipment_id: "" } : {}) })}
                        />
                      </td>
                      {editable && (
                        <td className="px-1 py-1">
                          <div className="flex gap-1">
                            <IconBtn label={t("common.moveUp")} disabled={i === 0} onClick={() => move(i, -1)}>
                              <ArrowUp className="h-4 w-4" />
                            </IconBtn>
                            <IconBtn label={t("common.moveDown")} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                              <ArrowDown className="h-4 w-4" />
                            </IconBtn>
                            <IconBtn label={`${t("common.delete")} ${n}`} onClick={() => change((rs) => rs.filter((_, j) => j !== i))}>
                              <Trash2 className="h-4 w-4" />
                            </IconBtn>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                <tr>
                  <td colSpan={editable ? 8 : 7} className="px-3 py-2 font-semibold">
                    {t("molds.tasks.count", { n: live.length })}
                  </td>
                  <td className="px-2 py-2 font-semibold num">{Math.round(plannedH * 10) / 10}</td>
                  <td className="px-2 py-2 text-right font-semibold num">{actualH}</td>
                  <td colSpan={editable ? 3 : 2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {editable && rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? t("common.saving") : t("common.save")}
            </Button>
            {dirty && <span className="text-sm font-medium text-warn">{t("molds.parts.unsaved")}</span>}
            <span className="text-sm text-slate-500">{t("molds.tasks.deleteNote")}</span>
          </div>
        )}
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        {state.error && <Alert tone="bad">{state.error}</Alert>}
        {state.message && !dirty && !note && <Alert tone="ok">{state.message}</Alert>}
      </form>

      {live.some((r) => r.planned_start && r.planned_end) && (
        <TaskGantt
          today={today}
          due={due}
          rows={live.map((r) => ({
            key: r.id,
            label: procName(r.process_id),
            start: r.planned_start,
            end: r.planned_end,
            actualStart: r.actual_start,
            actualEnd: r.actual_end,
            status: r.status,
          }))}
        />
      )}
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
    >
      {children}
    </button>
  );
}
