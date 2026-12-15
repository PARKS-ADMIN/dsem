"use client";
import {
  addDays,
  daysBetween,
  isWorkday,
  loadLevel,
  loadTable,
  nextWorkdayInclusive,
  prevWorkdayInclusive,
  pushFollowing,
  shiftBar,
  workdaysBetween,
  workdaysIn,
  type PlanBar,
  type WorkCalendar,
} from "@mes/core";
import { AlertTriangle, RotateCcw, Save, Wand2, X } from "lucide-react";
import { useMemo, useRef, useState, useTransition } from "react";
import { SignalDot } from "@/components/status";
import { Alert, Button, cx } from "@/components/ui";
import { rescheduleMolds, saveSchedule } from "@/lib/actions/schedule";
import type { PlanMold, PlanTask } from "@/lib/data/schedule";
import { t } from "@/lib/i18n";

type View = "mold" | "equipment" | "load";
type Edit = { start: string; end: string };
const OPEN = ["waiting", "in_progress", "paused"];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

interface Props {
  molds: PlanMold[];
  tasks: PlanTask[];
  allTasks: PlanTask[];
  equipment: { id: string; name: string }[];
  workers: { id: string; name: string }[];
  from: string;
  to: string;
  today: string;
  calendar: WorkCalendar;
  editable: boolean;
  initialView: View;
}

/** S32 본문: 보기 전환, 간트(끌어 옮기기·길이 조정), 부하표, 경고 패널, 저장·되돌리기·다시 계산 */
export function ScheduleBoard(props: Props) {
  const { molds, tasks, allTasks, equipment, from, to, today, calendar, editable } = props;
  const [view, setView] = useState<View>(props.initialView);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<PlanTask | null>(null);
  const [cascade, setCascade] = useState<{ id: string; edit: Edit; moved: PlanBar[] } | null>(null);
  const [cell, setCell] = useState<{ equipmentId: string; day: string } | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [focusMold, setFocusMold] = useState<string | null>(null);

  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = from, i = 0; d <= to && i < 100; d = addDays(d, 1), i++) out.push(d);
    return out;
  }, [from, to]);

  const eff = (x: PlanTask): PlanTask => (edits[x.id] ? { ...x, start: edits[x.id].start, end: edits[x.id].end } : x);
  const live = tasks.map(eff);
  const liveAll = allTasks.map(eff);
  const changed = Object.keys(edits).length;
  const equipName = new Map(equipment.map((e) => [e.id, e.name]));
  const moldById = new Map(molds.map((m) => [m.id, m]));

  // 부하표 (안 끝난 공정, 설비가 있는 것만)
  const load = useMemo(
    () =>
      loadTable(
        liveAll
          .filter((x) => x.equipmentId && x.start && x.end && OPEN.includes(x.status) && tasks.some((y) => y.id === x.id))
          .map((x) => ({ equipmentId: x.equipmentId!, start: x.start!, end: x.end!, minutes: x.minutes ?? 0 })),
        from,
        to,
        calendar,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edits, tasks, from, to],
  );

  // 경고: 과부하 칸, 예상완료 > 납기
  const warnings = useMemo(() => {
    const out: { key: string; text: string; go: () => void }[] = [];
    for (const [eid, row] of load) {
      for (const [d, c] of row) {
        if (c.pct > 100)
          out.push({
            key: `o-${eid}-${d}`,
            text: t("schedule.overload", { equipment: equipName.get(eid) ?? "", date: md(d), pct: c.pct }),
            go: () => {
              setView("load");
              setCell({ equipmentId: eid, day: d });
            },
          });
      }
    }
    for (const m of molds) {
      const ends = liveAll.filter((x) => x.moldId === m.id && x.end).map((x) => x.end!);
      const finish = ends.length ? ends.reduce((a, b) => (b > a ? b : a)) : m.expected;
      if (m.due && finish && finish > m.due)
        out.push({
          key: `l-${m.id}`,
          text: t("schedule.late", { mold: m.moldNo, expected: md(finish), due: md(m.due) }),
          go: () => {
            setView("mold");
            setFocusMold(m.id);
            requestAnimationFrame(() => document.getElementById(`mold-${m.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
          },
        });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, edits, molds]);

  /** 한 공정의 날짜를 바꾼다. 뒤 공정과 겹치면 같이 미룰지 묻는다 */
  function change(task: PlanTask, edit: Edit) {
    if (edit.end < edit.start) edit = { ...edit, end: edit.start };
    const bars: PlanBar[] = liveAll
      .filter((x) => x.moldId === task.moldId && x.start && x.end)
      .map((x) => ({ id: x.id, seq: x.seq, start: x.id === task.id ? edit.start : x.start!, end: x.id === task.id ? edit.end : x.end!, locked: !OPEN.includes(x.status) }));
    const moved = pushFollowing(bars, task.id, calendar);
    if (moved.length > 0) setCascade({ id: task.id, edit, moved });
    else setEdits((e) => ({ ...e, [task.id]: edit }));
  }

  function save() {
    setNote(null);
    start(async () => {
      const r = await saveSchedule(Object.entries(edits).map(([id, e]) => ({ id, ...e })));
      if (r.error) setNote({ tone: "bad", text: r.error });
      else {
        setEdits({});
        setNote({ tone: "ok", text: r.message ?? "" });
      }
    });
  }

  function recalc() {
    setNote(null);
    start(async () => {
      const r = await rescheduleMolds([...selected]);
      if (r.error) setNote({ tone: "bad", text: r.error });
      else {
        setEdits({});
        setSelected(new Set());
        setNote({ tone: "ok", text: r.message ?? "" });
      }
    });
  }

  const views: View[] = ["mold", "equipment", "load"];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="tablist" aria-label={t("common.view")}>
          {views.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cx("min-h-11 px-4 text-[15px] font-semibold", view === v ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50")}
            >
              {t(`schedule.views.${v}`)}
            </button>
          ))}
        </div>
        {editable && (
          <div className="ml-auto flex flex-wrap gap-2">
            {view === "mold" && (
              <Button type="button" variant="secondary" disabled={selected.size === 0 || pending} onClick={recalc}>
                <Wand2 className="h-4 w-4" /> {t("schedule.recalcSelected", { n: selected.size })}
              </Button>
            )}
            <Button type="button" variant="secondary" disabled={changed === 0 || pending} onClick={() => setEdits({})}>
              <RotateCcw className="h-4 w-4" /> {t("schedule.undo")}
            </Button>
            <Button type="button" disabled={changed === 0 || pending} onClick={save}>
              <Save className="h-4 w-4" /> {t("schedule.save")}
              {changed > 0 && <span className="rounded-full bg-white/25 px-2 text-sm">{changed}</span>}
            </Button>
          </div>
        )}
      </div>
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
      {editable && changed > 0 && <p className="text-sm text-amber-700">{t("schedule.unsaved", { n: changed })}</p>}

      <div className="grid gap-4 xl:grid-cols-[1fr_280px]">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
          {view === "load" ? (
            <LoadTable
              equipment={equipment}
              load={load}
              days={workdaysIn(from, to, calendar)}
              cell={cell}
              onCell={setCell}
              tasks={live}
              moldById={moldById}
            />
          ) : (
            <Gantt
              view={view}
              days={days}
              today={today}
              calendar={calendar}
              molds={molds}
              tasks={live}
              equipment={equipment}
              edits={edits}
              editable={editable}
              selected={selected}
              focusMold={focusMold}
              onSelect={(id, on) =>
                setSelected((s) => {
                  const n = new Set(s);
                  if (on) n.add(id);
                  else n.delete(id);
                  return n;
                })
              }
              onChange={change}
              onOpen={setEditing}
            />
          )}
        </div>
        <aside className="rounded-xl border border-slate-200 bg-white p-3" aria-label={t("schedule.warnings")}>
          <h2 className="mb-2 flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-warn" aria-hidden /> {t("schedule.warnings")} ({warnings.length})
          </h2>
          {warnings.length === 0 ? (
            <p className="text-sm text-slate-500">{t("schedule.noWarnings")}</p>
          ) : (
            <ul className="space-y-1">
              {warnings.map((w) => (
                <li key={w.key}>
                  <button type="button" onClick={w.go} className="w-full rounded-md px-2 py-1.5 text-left text-sm text-bad hover:bg-red-50">
                    {w.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {editing && (
        <EditDialog
          task={eff(editing)}
          mold={moldById.get(editing.moldId)}
          editable={editable && OPEN.includes(editing.status)}
          calendar={calendar}
          onClose={() => setEditing(null)}
          onApply={(e) => {
            setEditing(null);
            change(editing, e);
          }}
        />
      )}
      {cascade && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={t("schedule.cascadeTitle")}>
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <p className="text-lg font-semibold">{t("schedule.cascadeAsk", { n: cascade.moved.length })}</p>
            <div className="mt-4 flex gap-2">
              <Button
                type="button"
                onClick={() => {
                  setEdits((e) => {
                    const n = { ...e, [cascade.id]: cascade.edit };
                    for (const b of cascade.moved) n[b.id] = { start: b.start, end: b.end };
                    return n;
                  });
                  setCascade(null);
                }}
              >
                {t("schedule.pushAll")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEdits((e) => ({ ...e, [cascade.id]: cascade.edit }));
                  setCascade(null);
                }}
              >
                {t("schedule.onlyThis")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setCascade(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────── 간트 ───────── */

function barColor(x: PlanTask, today: string) {
  if (x.status === "done") return "bg-ok/70 text-white";
  if (x.end && x.end < today) return "bg-bad/80 text-white";
  if (x.status === "in_progress" || x.status === "paused") return "bg-brand-500 text-white";
  return "bg-slate-300 text-slate-800";
}

interface GanttProps {
  view: "mold" | "equipment";
  days: string[];
  today: string;
  calendar: WorkCalendar;
  molds: PlanMold[];
  tasks: PlanTask[];
  equipment: { id: string; name: string }[];
  edits: Record<string, Edit>;
  editable: boolean;
  selected: Set<string>;
  focusMold: string | null;
  onSelect: (id: string, on: boolean) => void;
  onChange: (task: PlanTask, e: Edit) => void;
  onOpen: (task: PlanTask) => void;
}

function Gantt(p: GanttProps) {
  const { days, today, calendar, tasks } = p;
  const first = days[0];
  const last = days[days.length - 1];
  const n = days.length;
  const inRange = (x: PlanTask) => x.start && x.end && x.end >= first && x.start <= last;
  const pct = (d: string) => (Math.max(0, Math.min(n, daysBetween(first, d))) / n) * 100;

  type Group = { key: string; head: React.ReactNode; lanes: PlanTask[][]; label: (x: PlanTask) => string };
  const groups: Group[] = [];
  if (p.view === "mold") {
    for (const m of p.molds) {
      const list = tasks.filter((x) => x.moldId === m.id && inRange(x)).sort((a, b) => a.seq - b.seq);
      const dueIn = m.due && m.due >= first && m.due <= last;
      if (list.length === 0 && !dueIn) continue;
      groups.push({
        key: m.id,
        head: (
          <div id={`mold-${m.id}`} className={cx("flex items-center gap-2 py-1", p.focusMold === m.id && "rounded bg-amber-100")}>
            {p.editable && (
              <input
                type="checkbox"
                aria-label={t("schedule.selectMold", { mold: m.moldNo })}
                checked={p.selected.has(m.id)}
                onChange={(e) => p.onSelect(m.id, e.target.checked)}
                className="h-4 w-4"
              />
            )}
            <SignalDot signal={m.signal} />
            <span className="shrink-0 font-bold whitespace-nowrap">{m.moldNo}</span>
            <span className="min-w-0 truncate text-sm text-slate-600">{m.name}</span>
            {m.due && <span className="ml-auto shrink-0 text-xs text-slate-500">{t("schedule.dueShort", { date: md(m.due) })}</span>}
          </div>
        ),
        lanes: list.map((x) => [x]),
        label: (x) => x.processName + (x.partName ? ` · ${x.partName}` : ""),
      });
    }
  } else {
    for (const e of p.equipment) {
      const list = tasks.filter((x) => x.equipmentId === e.id && inRange(x)).sort((a, b) => (a.start! < b.start! ? -1 : 1));
      // 겹치는 막대는 줄을 나눈다
      const lanes: PlanTask[][] = [];
      for (const x of list) {
        const lane = lanes.find((l) => l[l.length - 1].end! < x.start!);
        if (lane) lane.push(x);
        else lanes.push([x]);
      }
      groups.push({
        key: e.id,
        head: <div className="py-1 font-bold">{e.name}</div>,
        lanes: lanes.length ? lanes : [[]],
        label: (x) => `${p.molds.find((m) => m.id === x.moldId)?.moldNo ?? ""} ${x.processName}`,
      });
    }
  }

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[200px_1fr] text-xs text-slate-500">
          <div />
          <div className="relative flex h-7 border-b border-slate-200">
            {days.map((d) => (
              <div
                key={d}
                className={cx("flex-1 border-l border-slate-100 pt-1 text-center", !isWorkday(d, calendar) && "bg-slate-50", d === today && "font-bold text-brand-700")}
              >
                {n <= 31 || d.endsWith("-01") || d === first ? md(d) : ""}
              </div>
            ))}
          </div>
        </div>
        {groups.length === 0 && <p className="p-6 text-center text-slate-500">{t("schedule.empty")}</p>}
        {groups.map((g) => (
          <div key={g.key} className="border-b border-slate-100">
            <div className="grid grid-cols-[200px_1fr]">
              <div className="min-w-0 pr-2">{g.head}</div>
              <div className="relative">
                <DayBackground days={days} today={today} calendar={calendar} />
              </div>
            </div>
            {g.lanes.map((lane, li) => (
              <div key={li} className="grid grid-cols-[200px_1fr]">
                <div className="truncate py-0.5 pr-2 pl-6 text-sm text-slate-600">{p.view === "mold" && lane[0] ? g.label(lane[0]) : ""}</div>
                <div className="relative h-8">
                  <DayBackground days={days} today={today} calendar={calendar} />
                  {lane.map((x) => (
                    <Bar
                      key={x.id}
                      task={x}
                      left={pct(x.start! < first ? first : x.start!)}
                      width={pct(addDays(x.end! > last ? last : x.end!, 1)) - pct(x.start! < first ? first : x.start!)}
                      label={p.view === "mold" ? (p.equipment.find((e) => e.id === x.equipmentId)?.name ?? (x.isOutsourced ? t("molds.tasks.outsourced") : "")) : g.label(x)}
                      color={barColor(x, today)}
                      edited={Boolean(p.edits[x.id])}
                      draggable={p.editable && OPEN.includes(x.status)}
                      dayCount={n}
                      calendar={calendar}
                      onChange={p.onChange}
                      onOpen={p.onOpen}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function DayBackground({ days, today, calendar }: { days: string[]; today: string; calendar: WorkCalendar }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex" aria-hidden>
      {days.map((d) => (
        <div key={d} className={cx("flex-1 border-l border-slate-100", !isWorkday(d, calendar) && "bg-slate-50", d === today && "border-l-2 border-l-brand-600")} />
      ))}
    </div>
  );
}

function Bar(p: {
  task: PlanTask;
  left: number;
  width: number;
  label: string;
  color: string;
  edited: boolean;
  draggable: boolean;
  dayCount: number;
  calendar: WorkCalendar;
  onChange: (task: PlanTask, e: Edit) => void;
  onOpen: (task: PlanTask) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; mode: "move" | "resize"; dayPx: number; moved: boolean } | null>(null);
  const [delta, setDelta] = useState(0);
  const [mode, setMode] = useState<"move" | "resize">("move");
  const x = p.task;

  function down(e: React.PointerEvent, m: "move" | "resize") {
    if (!p.draggable) return;
    const parent = ref.current?.parentElement;
    if (!parent) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, mode: m, dayPx: parent.clientWidth / p.dayCount, moved: false };
    setMode(m);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
    setDelta(Math.round((e.clientX - d.x) / d.dayPx));
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    const n = delta;
    setDelta(0);
    if (!d) return;
    if (!d.moved || n === 0) {
      if (!d.moved) p.onOpen(x);
      return;
    }
    if (d.mode === "move") {
      const target = nextWorkdayInclusive(addDays(x.start!, n), p.calendar);
      const shift = workdaysBetween(nextWorkdayInclusive(x.start!, p.calendar), target, p.calendar);
      p.onChange(x, shiftBar(x.start!, x.end!, shift, p.calendar));
    } else {
      const end = prevWorkdayInclusive(addDays(x.end!, n), p.calendar);
      p.onChange(x, { start: x.start!, end: end < x.start! ? x.start! : end });
    }
  }

  const unit = 100 / p.dayCount;
  const style =
    mode === "move"
      ? { left: `${p.left + delta * unit}%`, width: `${Math.max(p.width, 1)}%` }
      : { left: `${p.left}%`, width: `${Math.max(p.width + delta * unit, unit)}%` };

  return (
    <button
      ref={ref}
      type="button"
      data-testid="plan-bar"
      data-task={x.id}
      title={`${x.processName} ${md(x.start!)}~${md(x.end!)}`}
      aria-label={`${x.processName} ${x.start}~${x.end}`}
      onPointerDown={(e) => down(e, "move")}
      onPointerMove={move}
      onPointerUp={up}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          p.onOpen(x);
        }
      }}
      className={cx(
        "absolute top-1 bottom-1 flex touch-none items-center overflow-hidden rounded px-1.5 text-left text-xs font-semibold whitespace-nowrap select-none",
        p.color,
        p.draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        p.edited && "ring-2 ring-amber-500",
      )}
      style={style}
    >
      <span className="truncate">{p.label}</span>
      {p.draggable && (
        <span
          aria-hidden
          onPointerDown={(e) => down(e, "resize")}
          onPointerMove={move}
          onPointerUp={up}
          className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize bg-black/10"
        />
      )}
    </button>
  );
}

function EditDialog({
  task,
  mold,
  editable,
  calendar,
  onClose,
  onApply,
}: {
  task: PlanTask;
  mold: PlanMold | undefined;
  editable: boolean;
  calendar: WorkCalendar;
  onClose: () => void;
  onApply: (e: Edit) => void;
}) {
  const [s, setS] = useState(task.start ?? "");
  const [e, setE] = useState(task.end ?? "");
  const bad = !s || !e || e < s;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={t("schedule.editTitle")}>
      <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-start">
          <div className="flex-1">
            <div className="text-sm text-slate-500">{mold?.moldNo}</div>
            <h2 className="text-lg font-bold">
              {task.processName}
              {task.partName ? ` · ${task.partName}` : ""}
            </h2>
            <div className="text-sm text-slate-500">
              {t(`enums.taskStatus.${task.status}`)}
              {task.minutes ? ` · ${t("schedule.plannedH", { h: Math.round((task.minutes / 60) * 10) / 10 })}` : ""}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded p-1 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold">{t("molds.tasks.start")}</span>
            <input type="date" value={s} disabled={!editable} onChange={(ev) => setS(ev.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold">{t("molds.tasks.end")}</span>
            <input type="date" value={e} disabled={!editable} onChange={(ev) => setE(ev.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
          </label>
        </div>
        {s && !isWorkday(s, calendar) && <p className="mt-2 text-sm text-amber-700">{t("schedule.holidayStart")}</p>}
        {editable && (
          <div className="mt-4 flex gap-2">
            <Button type="button" disabled={bad} onClick={() => onApply({ start: s, end: e })}>
              {t("schedule.apply")}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────── 부하표 ───────── */

function LoadTable({
  equipment,
  load,
  days,
  cell,
  onCell,
  tasks,
  moldById,
}: {
  equipment: { id: string; name: string }[];
  load: Map<string, Map<string, { minutes: number; pct: number }>>;
  days: string[];
  cell: { equipmentId: string; day: string } | null;
  onCell: (c: { equipmentId: string; day: string } | null) => void;
  tasks: PlanTask[];
  moldById: Map<string, PlanMold>;
}) {
  const tone = { none: "text-slate-300", ok: "bg-ok/10 text-ok", warn: "bg-amber-100 text-amber-800", over: "bg-red-100 font-bold text-bad" };
  const list = cell
    ? tasks.filter((x) => x.equipmentId === cell.equipmentId && x.start && x.end && x.start <= cell.day && x.end >= cell.day && OPEN.includes(x.status))
    : [];
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm" aria-label={t("schedule.views.load")}>
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="sticky left-0 bg-white px-2 py-1 text-left">{t("molds.tasks.equipment")}</th>
              {days.map((d) => (
                <th key={d} className="px-1 py-1 text-center font-semibold">
                  {md(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {equipment.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <th scope="row" className="sticky left-0 bg-white px-2 py-1 text-left font-semibold whitespace-nowrap">
                  {e.name}
                </th>
                {days.map((d) => {
                  const c = load.get(e.id)?.get(d);
                  const pct = c?.pct ?? 0;
                  const active = cell?.equipmentId === e.id && cell.day === d;
                  return (
                    <td key={d} className="p-0.5">
                      <button
                        type="button"
                        aria-label={`${e.name} ${d} ${pct}%`}
                        onClick={() => onCell(active ? null : { equipmentId: e.id, day: d })}
                        className={cx("h-9 w-full rounded text-center num", tone[loadLevel(pct)], active && "ring-2 ring-brand-600")}
                      >
                        {pct > 0 ? `${pct}%` : "·"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">{t("schedule.loadHelp")}</p>
      {cell && (
        <div className="rounded-lg border border-slate-200 p-3" data-testid="load-detail">
          <h3 className="mb-2 font-bold">
            {t("schedule.cellTitle", { equipment: equipment.find((e) => e.id === cell.equipmentId)?.name ?? "", date: md(cell.day) })}
          </h3>
          {list.length === 0 ? (
            <p className="text-sm text-slate-500">{t("schedule.cellEmpty")}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {list.map((x) => (
                <li key={x.id}>
                  <b>{moldById.get(x.moldId)?.moldNo}</b> {x.processName}
                  {x.partName ? ` · ${x.partName}` : ""} — {md(x.start!)}~{md(x.end!)}
                  {x.minutes ? ` (${Math.round((x.minutes / 60) * 10) / 10}h)` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
