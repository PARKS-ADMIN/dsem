"use client";
import { History, UserRound } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, Badge, Button, cx } from "@/components/ui";
import { assignTask, carryOverTasks } from "@/lib/actions/schedule";
import { t } from "@/lib/i18n";
import type { TaskStatus } from "@/lib/types";

export interface DispatchCard {
  id: string;
  moldNo: string;
  processName: string;
  partName: string | null;
  equipmentName: string | null;
  minutes: number | null;
  start: string | null;
  end: string | null;
  status: TaskStatus;
  assigneeId: string | null;
  dispatchDate: string | null;
  note: string | null;
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const hours = (m: number | null) => (m ? Math.round((m / 60) * 10) / 10 : 0);

/** S34: 왼쪽 배정 안 된 공정 → 오른쪽 작업자 칸으로 끌어 놓기 (또는 카드의 선택 상자) */
export function DispatchBoard({
  date,
  unassigned,
  assigned,
  workers,
}: {
  date: string;
  unassigned: DispatchCard[];
  assigned: DispatchCard[];
  workers: { id: string; name: string }[];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // 끌어 놓은 즉시 화면에 반영 (서버 응답 전)
  const [moves, setMoves] = useState<Record<string, string | null>>({});
  const all = [...unassigned, ...assigned].map((c) => (c.id in moves ? { ...c, assigneeId: moves[c.id] } : c));

  function assign(taskId: string, workerId: string | null) {
    setError(null);
    setMessage(null);
    setMoves((m) => ({ ...m, [taskId]: workerId }));
    start(async () => {
      const r = await assignTask(taskId, workerId, date);
      if (r.error) {
        setError(r.error);
        setMoves((m) => {
          const n = { ...m };
          delete n[taskId];
          return n;
        });
      }
    });
  }

  const drop = (workerId: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/task");
    if (id) assign(id, workerId);
  };
  const dragOver = (key: string) => (e: React.DragEvent) => {
    e.preventDefault();
    setOver(key);
  };

  const left = all.filter((c) => !c.assigneeId);
  const hours0 = (list: DispatchCard[]) => Math.round(list.reduce((s, c) => s + hours(c.minutes), 0) * 10) / 10;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await carryOverTasks(date);
              if (r.error) setError(r.error);
              else setMessage(r.message ?? null);
            })
          }
        >
          <History className="h-4 w-4" /> {t("dispatch.carryOver")}
        </Button>
        <span className="text-sm text-slate-500">{t("dispatch.dragHelp")}</span>
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      {message && <Alert tone="ok">{message}</Alert>}

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <section
          aria-label={t("dispatch.unassigned")}
          onDragOver={dragOver("none")}
          onDragLeave={() => setOver(null)}
          onDrop={drop(null)}
          className={cx("rounded-xl border-2 border-dashed bg-slate-50 p-3", over === "none" ? "border-brand-500" : "border-slate-200")}
        >
          <h2 className="mb-2 font-bold">
            {t("dispatch.unassigned")} <Badge>{left.length}</Badge>
          </h2>
          <p className="mb-2 text-xs text-slate-500">{t("dispatch.unassignedHelp")}</p>
          <ul className="space-y-2">
            {left.map((c) => (
              <Card key={c.id} card={c} date={date} workers={workers} onAssign={assign} />
            ))}
          </ul>
          {left.length === 0 && <p className="py-4 text-center text-sm text-slate-500">{t("dispatch.noneLeft")}</p>}
        </section>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {workers.map((w) => {
            const mine = all.filter((c) => c.assigneeId === w.id);
            return (
              <section
                key={w.id}
                aria-label={w.name}
                data-testid="worker-column"
                onDragOver={dragOver(w.id)}
                onDragLeave={() => setOver(null)}
                onDrop={drop(w.id)}
                className={cx("min-h-40 rounded-xl border-2 bg-white p-3", over === w.id ? "border-brand-500 bg-brand-50" : "border-slate-200")}
              >
                <h2 className="mb-2 flex items-center gap-1.5 font-bold">
                  <UserRound className="h-4 w-4 text-brand-600" aria-hidden /> {w.name}
                  <span className="ml-auto text-sm font-normal text-slate-500">
                    {t("dispatch.count", { n: mine.length, h: hours0(mine) })}
                  </span>
                </h2>
                <ul className="space-y-2">
                  {mine.map((c) => (
                    <Card key={c.id} card={c} date={date} workers={workers} onAssign={assign} />
                  ))}
                </ul>
              </section>
            );
          })}
          {workers.length === 0 && <Alert tone="warn">{t("dispatch.noWorkers")}</Alert>}
        </div>
      </div>
    </div>
  );
}

function Card({
  card,
  date,
  workers,
  onAssign,
}: {
  card: DispatchCard;
  date: string;
  workers: { id: string; name: string }[];
  onAssign: (taskId: string, workerId: string | null) => void;
}) {
  const late = card.end && card.end < date;
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task", card.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      data-testid="dispatch-card"
      className="cursor-grab rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm active:cursor-grabbing"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">
            {card.moldNo} · {card.processName}
          </div>
          <div className="truncate text-sm text-slate-600">{[card.partName, card.equipmentName].filter(Boolean).join(" · ") || " "}</div>
          <div className="mt-0.5 flex flex-wrap gap-1 text-xs text-slate-500">
            {card.start && card.end && <span className={late ? "font-semibold text-bad" : ""}>{md(card.start)}~{md(card.end)}</span>}
            {card.minutes ? <span>· {hours(card.minutes)}h</span> : null}
            {card.status !== "waiting" && <Badge tone="info">{t(`enums.taskStatus.${card.status}`)}</Badge>}
            {card.assigneeId && card.dispatchDate && card.dispatchDate < date && <Badge tone="warn">{t("dispatch.fromBefore", { date: md(card.dispatchDate) })}</Badge>}
          </div>
        </div>
      </div>
      <select
        aria-label={t("dispatch.assignTo", { task: `${card.moldNo} ${card.processName}` })}
        value={card.assigneeId ?? ""}
        onChange={(e) => onAssign(card.id, e.target.value || null)}
        className="mt-2 min-h-9 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-sm"
      >
        <option value="">{t("dispatch.notAssigned")}</option>
        {workers.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </li>
  );
}
