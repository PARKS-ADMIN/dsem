"use client";
import { workMinutes } from "@mes/core";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Pause,
  Play,
  Search,
  Square,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { SignalDot } from "@/components/status";
import { Alert, Button, buttonClass, cx } from "@/components/ui";
import { findMolds, moldTasksForShop } from "@/lib/actions/shop";
import type {
  MoldHit,
  OpenLog,
  Option,
  ShopRefs,
  ShopTask,
} from "@/lib/data/shop";
import { t } from "@/lib/i18n";
import {
  flushQueue,
  onQueueChange,
  queueView,
  readQueue,
  sendOrQueue,
  type QueueItem,
  type RefPayload,
} from "@/lib/shop/offline";
import { DowntimeDialog } from "./downtime-dialog";

type Lunch = { lunchStart: string; lunchEnd: string };

export function hm(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0
    ? t("shop.hm", { h, m: String(m % 60).padStart(2, "0") })
    : t("shop.m", { m });
}

/** S40 본문: 진행 중 카드 · 오늘 내 작업 · 다른 작업 찾기 · 비가동 */
export function ShopHome({
  open,
  tasks,
  recent,
  refs,
  lunch,
  saved,
}: {
  open: OpenLog | null;
  tasks: ShopTask[];
  recent: MoldHit[];
  refs: ShopRefs;
  lunch: Lunch;
  saved: boolean;
}) {
  const [starting, setStarting] = useState<ShopTask | null>(null);
  const [downtime, setDowntime] = useState(false);
  const [finishing, setFinishing] = useState<{
    ref: RefPayload;
    title: string;
  } | null>(null);
  const { queue, errors, clearErrors } = useOfflineQueue();
  const qv = queueView(queue);
  // 기기에 저장된 기록을 반영한 '지금 진행 중'
  const serverOpen =
    open && !qv.closedLogIds.has(open.id) && !qv.pendingStart ? open : null;
  const pending = qv.pendingStart;
  const runningTaskId = pending ? pending.payload.taskId : serverOpen?.taskId;
  const visible = tasks.filter((x) => x.id !== runningTaskId);
  const current: Current | null = pending
    ? {
        label: `${pending.payload.view.moldNo} ${pending.payload.view.processName}`,
        logId: null,
      }
    : serverOpen
      ? {
          label: `${serverOpen.moldNo} ${serverOpen.processName}`,
          logId: serverOpen.id,
        }
      : null;

  return (
    <div className="space-y-6">
      {saved && <SavedToast />}
      {queue.length > 0 && (
        <div
          role="status"
          data-testid="offline-banner"
          className="flex items-center gap-2 rounded-xl bg-amber-100 px-4 py-3 text-[15px] font-semibold text-amber-900"
        >
          <CloudOff className="h-5 w-5 shrink-0" aria-hidden />{" "}
          {t("shop.offline.waiting", { n: queue.length })}
        </div>
      )}
      {errors.length > 0 && (
        <div className="space-y-2">
          <Alert tone="bad">
            {t("shop.offline.rejected", { list: errors.join(" / ") })}
          </Alert>
          <Button type="button" variant="ghost" onClick={clearErrors}>
            {t("common.close")}
          </Button>
        </div>
      )}

      {serverOpen && (
        <OpenCard
          log={serverOpen}
          lunch={lunch}
          pausedOverride={qv.paused}
          onFinishOffline={() =>
            setFinishing({
              ref: { logId: serverOpen.id, startEventId: null },
              title: `${serverOpen.moldNo} · ${serverOpen.processName}`,
            })
          }
        />
      )}
      {pending && (
        <PendingCard
          item={pending}
          paused={qv.paused ?? null}
          lunch={lunch}
          onFinish={() =>
            setFinishing({
              ref: { logId: null, startEventId: pending.payload.clientEventId },
              title: `${pending.payload.view.moldNo} · ${pending.payload.view.processName}`,
            })
          }
        />
      )}

      <section>
        <h2 className="mb-3 text-xl font-bold">{t("shop.myTasks")}</h2>
        {visible.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center text-slate-500">
            {open ? t("shop.noOtherTasks") : t("shop.noTasks")}
          </p>
        ) : (
          <ul className="space-y-3">
            {visible.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onStart={() => setStarting(task)}
              />
            ))}
          </ul>
        )}
      </section>

      <FindOther
        recent={recent}
        openTaskId={runningTaskId ?? null}
        onStart={setStarting}
      />

      <div className="flex flex-wrap gap-3 border-t border-slate-200 pt-5">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={() => setDowntime(true)}
        >
          <Wrench className="h-5 w-5" aria-hidden /> {t("shop.downtime.button")}
        </Button>
      </div>

      {starting && (
        <StartDialog
          task={starting}
          current={current}
          equipment={refs.equipment}
          onClose={() => setStarting(null)}
        />
      )}
      {finishing && (
        <QuickFinishDialog
          target={finishing}
          defectTypes={refs.defectTypes}
          onClose={() => setFinishing(null)}
        />
      )}
      {downtime && (
        <DowntimeDialog refs={refs} onClose={() => setDowntime(false)} />
      )}
    </div>
  );
}

type Current = { label: string; logId: string | null };

const emptyQueue: QueueItem[] = [];
let cache: { raw: string; value: QueueItem[] } = {
  raw: "[]",
  value: emptyQueue,
};
function snapshot(): QueueItem[] {
  const raw = localStorage.getItem("dsem-shop-queue") ?? "[]";
  if (raw !== cache.raw) cache = { raw, value: readQueue() };
  return cache.value;
}

/** 기기 대기열 상태 + 연결되면 자동 전송 (F2-7) */
function useOfflineQueue() {
  const router = useRouter();
  const queue = useSyncExternalStore(onQueueChange, snapshot, () => emptyQueue);
  const [errors, setErrors] = useState<string[]>([]);
  const flush = useCallback(async () => {
    if (!navigator.onLine || readQueue().length === 0) return;
    const r = await flushQueue();
    if (r.errors.length) setErrors((e) => [...e, ...r.errors]);
    if (r.sent > 0) router.refresh();
  }, [router]);
  useEffect(() => {
    const first = setTimeout(flush, 0);
    const id = setInterval(flush, 15_000);
    window.addEventListener("online", flush);
    const off = onQueueChange(() => {
      if (navigator.onLine) flush();
    });
    return () => {
      clearTimeout(first);
      clearInterval(id);
      window.removeEventListener("online", flush);
      off();
    };
  }, [flush]);
  return { queue, errors, clearErrors: () => setErrors([]) };
}

/** "저장됐습니다" 알림: 4초 뒤 사라지고 주소의 ?saved=1 도 지운다 (다음 저장 때 다시 뜨게) */
function SavedToast() {
  const [show, setShow] = useState(true);
  useEffect(() => {
    window.history.replaceState(null, "", "/shop");
    const id = setTimeout(() => setShow(false), 4000);
    return () => clearTimeout(id);
  }, []);
  if (!show) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl bg-ok/10 px-4 py-3 text-lg font-semibold text-ok"
    >
      <CheckCircle2 className="h-6 w-6" aria-hidden /> {t("shop.savedToast")}
    </div>
  );
}

function OpenCard({
  log,
  lunch,
  pausedOverride,
  onFinishOffline,
}: {
  log: OpenLog;
  lunch: Lunch;
  /** 기기에 저장된 일시정지/다시 시작 (없으면 undefined) */
  pausedOverride: { since: string } | null | undefined;
  onFinishOffline: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const pausedSince =
    pausedOverride === undefined
      ? log.pausedSince
      : (pausedOverride?.since ?? null);
  const paused = Boolean(pausedSince);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const pausedNow = pausedSince
    ? Math.max(0, (now - Date.parse(pausedSince)) / 60_000)
    : 0;
  const minutes = workMinutes(
    log.startedAt,
    new Date(now),
    lunch,
    log.pausedMinutes + pausedNow,
  );

  function toggle() {
    setError(null);
    start(async () => {
      const r = await sendOrQueue({
        kind: paused ? "resume" : "pause",
        payload: { logId: log.id, startEventId: null },
      });
      if (r.error) setError(r.error);
    });
  }

  return (
    <section
      aria-label={t("shop.running")}
      data-testid="open-card"
      className={cx(
        "rounded-2xl border-2 p-5 shadow-sm",
        paused ? "border-warn bg-amber-50" : "border-brand-500 bg-brand-50",
      )}
    >
      <div className="mb-1 text-sm font-bold text-brand-700">
        {paused ? t("shop.pausedLabel") : t("shop.running")}
      </div>
      <div className="text-2xl font-extrabold">
        {log.moldNo} · {log.processName}
      </div>
      <div className="mt-1 text-[15px] text-slate-700">
        {[
          log.moldName,
          log.partName,
          log.equipmentName ?? t("shop.noEquipment"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-sm text-slate-600">{t("shop.elapsed")}</span>
        <span className="text-3xl font-extrabold num" data-testid="elapsed">
          {hm(minutes)}
        </span>
      </div>
      {error && (
        <div className="mt-3">
          <Alert tone="bad">{error}</Alert>
        </div>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button
          type="button"
          size="lg"
          variant="secondary"
          onClick={toggle}
          disabled={pending}
          className="min-h-16 text-xl"
        >
          {paused ? (
            <Play className="h-6 w-6" aria-hidden />
          ) : (
            <Pause className="h-6 w-6" aria-hidden />
          )}
          {paused ? t("shop.resume") : t("shop.pause")}
        </Button>
        <Link
          href={`/shop/finish/${log.id}`}
          onClick={(e) => {
            // 연결이 끊겼으면 종료 화면을 열 수 없으니 간단 종료 창으로
            if (!navigator.onLine || readQueue().length > 0) {
              e.preventDefault();
              onFinishOffline();
            }
          }}
          className={cx(buttonClass("primary", "lg"), "min-h-16 text-xl")}
        >
          <Square className="h-6 w-6" aria-hidden /> {t("shop.finishWork")}
        </Link>
      </div>
    </section>
  );
}

function TaskCard({ task, onStart }: { task: ShopTask; onStart: () => void }) {
  return (
    <li
      className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      data-testid="task-card"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xl font-bold">
          <SignalDot signal={task.signal} />
          <span className="truncate">
            {task.moldNo} · {task.processName}
          </span>
        </div>
        <div className="mt-1 truncate text-[15px] text-slate-600">
          {[
            task.moldName,
            task.partName,
            task.equipmentName ??
              (task.isOutsourced ? t("molds.tasks.outsourced") : null),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        <div className="mt-1 text-sm text-slate-500">
          {task.plannedMinutes
            ? t("shop.planned", { time: hm(task.plannedMinutes) })
            : null}
          {task.dueDate
            ? ` · ${t("shop.due", { date: task.dueDate.slice(5).replace("-", "/") })}`
            : null}
          {task.status === "paused" || task.status === "in_progress"
            ? ` · ${t(`enums.taskStatus.${task.status}`)}`
            : null}
        </div>
      </div>
      <Button
        type="button"
        size="lg"
        onClick={onStart}
        className="min-h-16 min-w-28 text-xl"
      >
        <Play className="h-6 w-6" aria-hidden /> {t("shop.start")}
      </Button>
    </li>
  );
}

/** [시작] → "MCT 2호기에서 시작할까요? [예] [설비 변경]" */
function StartDialog({
  task,
  current: open,
  equipment,
  onClose,
}: {
  task: ShopTask;
  current: Current | null;
  equipment: { id: string; name: string }[];
  onClose: () => void;
}) {
  const [equipId, setEquipId] = useState<string | null>(task.equipmentId);
  const [choosing, setChoosing] = useState(false);
  const [eventId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const equipName =
    equipment.find((e) => e.id === equipId)?.name ?? task.equipmentName;

  function go() {
    setError(null);
    start(async () => {
      const r = await sendOrQueue({
        kind: "start",
        payload: {
          taskId: task.id,
          equipmentId: equipId,
          clientEventId: eventId,
          closeOpen: Boolean(open),
          view: {
            moldNo: task.moldNo,
            processName: task.processName,
            partName: task.partName,
            equipmentName: equipName ?? null,
            closesLogId: open?.logId ?? null,
          },
        },
      });
      if (r.error) setError(r.error);
      else if (r.needClose) setError(t("shop.alreadyRunning"));
      else onClose();
    });
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t("shop.startConfirmTitle")}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
        <div className="text-sm text-slate-500">
          {task.moldNo} · {task.processName}
          {task.partName ? ` · ${task.partName}` : ""}
        </div>
        {choosing ? (
          <>
            <h2 className="mt-1 mb-3 text-2xl font-bold">
              {t("shop.pickEquipment")}
            </h2>
            <ul className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setEquipId(null);
                    setChoosing(false);
                  }}
                  className="h-14 w-full rounded-xl border-2 border-slate-200 text-lg font-semibold"
                >
                  {t("shop.noEquipment")}
                </button>
              </li>
              {equipment.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setEquipId(e.id);
                      setChoosing(false);
                    }}
                    className={cx(
                      "h-14 w-full rounded-xl border-2 text-lg font-semibold",
                      e.id === equipId
                        ? "border-brand-600 bg-brand-50"
                        : "border-slate-200",
                    )}
                  >
                    {e.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2 className="mt-1 text-2xl font-bold">
              {equipName
                ? t("shop.startOn", { equipment: equipName })
                : t("shop.startTask", { process: task.processName })}
            </h2>
            {open && (
              <div className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-[15px] text-amber-900">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
                <span>{t("shop.closeOpenFirst", { task: open.label })}</span>
              </div>
            )}
            {error && (
              <div className="mt-3">
                <Alert tone="bad">{error}</Alert>
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button
                type="button"
                size="lg"
                onClick={go}
                disabled={pending}
                className="min-h-16 text-xl"
              >
                {t("common.yes")}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="secondary"
                onClick={() => setChoosing(true)}
                disabled={pending}
                className="min-h-16 text-lg"
              >
                {equipName
                  ? t("shop.changeEquipment")
                  : t("shop.chooseEquipment")}
              </Button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-3 w-full py-2 text-slate-500"
            >
              {t("common.cancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** [다른 작업 찾기]: 금형번호 숫자 검색 또는 최근 금형 5개 → 공정 → [시작] */
function FindOther({
  recent,
  openTaskId,
  onStart,
}: {
  recent: MoldHit[];
  openTaskId: string | null;
  onStart: (t: ShopTask) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<MoldHit[] | null>(null);
  const [mold, setMold] = useState<MoldHit | null>(null);
  const [tasks, setTasks] = useState<ShopTask[] | null>(null);
  const [pending, start] = useTransition();

  function search(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await findMolds(q);
      setHits(r.molds);
    });
  }

  function pick(m: MoldHit) {
    setMold(m);
    setTasks(null);
    start(async () => {
      const r = await moldTasksForShop(m.id);
      setTasks(r.tasks);
    });
  }

  if (!opened) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="lg"
        onClick={() => setOpened(true)}
        className="w-full"
      >
        <Search className="h-5 w-5" aria-hidden /> {t("shop.findOther")}
      </Button>
    );
  }

  const list = hits ?? recent;
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4"
      aria-label={t("shop.findOther")}
    >
      <h2 className="mb-3 text-xl font-bold">{t("shop.findOther")}</h2>
      <form onSubmit={search} className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          inputMode="numeric"
          aria-label={t("shop.moldNoSearch")}
          placeholder={t("shop.moldNoSearch")}
          className="min-h-14 flex-1 rounded-xl border border-slate-300 px-4 text-xl"
        />
        <Button type="submit" size="lg" disabled={pending}>
          {t("common.search")}
        </Button>
      </form>
      <div className="mt-3 text-sm text-slate-500">
        {hits
          ? t("shop.searchResult", { n: hits.length })
          : t("shop.recentMolds")}
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {list.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => pick(m)}
              className={cx(
                "min-h-12 rounded-xl border-2 px-4 text-left",
                mold?.id === m.id
                  ? "border-brand-600 bg-brand-50"
                  : "border-slate-200",
              )}
            >
              <span className="text-lg font-bold">{m.moldNo}</span>
              {m.name && (
                <span className="ml-2 text-sm text-slate-600">{m.name}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {mold && tasks && (
        <div className="mt-4">
          <h3 className="mb-2 font-bold">
            {t("shop.tasksOf", { mold: mold.moldNo })}
          </h3>
          {tasks.filter((x) => x.id !== openTaskId).length === 0 ? (
            <p className="text-slate-500">{t("shop.noOpenTasks")}</p>
          ) : (
            <ul className="space-y-2">
              {tasks
                .filter((x) => x.id !== openTaskId)
                .map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onStart={() => onStart(task)}
                  />
                ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** 기기에 저장만 된(아직 전송 전) 진행 중 작업 */
function PendingCard({
  item,
  paused,
  lunch,
  onFinish,
}: {
  item: QueueItem & { kind: "start" };
  paused: { since: string } | null;
  lunch: Lunch;
  onFinish: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  const v = item.payload.view;
  const pausedNow = paused
    ? Math.max(0, (now - Date.parse(paused.since)) / 60_000)
    : 0;
  const minutes = workMinutes(item.at, new Date(now), lunch, pausedNow);
  const ref = { logId: null, startEventId: item.payload.clientEventId };
  return (
    <section
      aria-label={t("shop.running")}
      data-testid="pending-card"
      className="rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50 p-5"
    >
      <div className="mb-1 flex items-center gap-1.5 text-sm font-bold text-amber-800">
        <CloudOff className="h-4 w-4" aria-hidden />{" "}
        {paused ? t("shop.pausedLabel") : t("shop.running")} ·{" "}
        {t("shop.offline.savedOnDevice")}
      </div>
      <div className="text-2xl font-extrabold">
        {v.moldNo} · {v.processName}
      </div>
      <div className="mt-1 text-[15px] text-slate-700">
        {[v.partName, v.equipmentName ?? t("shop.noEquipment")]
          .filter(Boolean)
          .join(" · ")}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-sm text-slate-600">{t("shop.elapsed")}</span>
        <span className="text-3xl font-extrabold num">{hm(minutes)}</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button
          type="button"
          size="lg"
          variant="secondary"
          className="min-h-16 text-xl"
          onClick={() =>
            sendOrQueue({ kind: paused ? "resume" : "pause", payload: ref })
          }
        >
          {paused ? (
            <Play className="h-6 w-6" aria-hidden />
          ) : (
            <Pause className="h-6 w-6" aria-hidden />
          )}
          {paused ? t("shop.resume") : t("shop.pause")}
        </Button>
        <Button
          type="button"
          size="lg"
          className="min-h-16 text-xl"
          onClick={onFinish}
        >
          <Square className="h-6 w-6" aria-hidden /> {t("shop.finishWork")}
        </Button>
      </div>
    </section>
  );
}

/** 연결이 끊겼을 때의 간단 종료 (결과·불량유형·메모만, 사진은 연결된 뒤 사무 화면에서) */
function QuickFinishDialog({
  target,
  defectTypes,
  onClose,
}: {
  target: { ref: RefPayload; title: string };
  defectTypes: Option[];
  onClose: () => void;
}) {
  const [result, setResult] = useState<"done" | "partial" | "defect" | null>(
    null,
  );
  const [defect, setDefect] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save() {
    if (!result) return setError(t("shop.finish.pickResult"));
    if (result === "defect" && !defect)
      return setError(t("shop.finish.pickDefect"));
    start(async () => {
      const r = await sendOrQueue({
        kind: "finish",
        payload: {
          ...target.ref,
          result,
          defectTypeId: result === "defect" ? defect : null,
          inspectionValues: [],
          note,
          photoPaths: [],
        },
      });
      if (r.error) setError(r.error);
      else onClose();
    });
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t("shop.finish.title")}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="text-sm text-slate-500">{target.title}</div>
        <h2 className="mb-1 text-2xl font-bold">{t("shop.finish.title")}</h2>
        <p className="mb-3 text-sm text-amber-800">
          {t("shop.offline.quickFinishHelp")}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(["done", "partial", "defect"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={result === k}
              onClick={() => setResult(k)}
              className={cx(
                "min-h-16 rounded-xl border-2 text-lg font-bold",
                result === k
                  ? "border-brand-600 bg-brand-50"
                  : "border-slate-200",
              )}
            >
              {t(`shop.finish.results.${k}`)}
            </button>
          ))}
        </div>
        {result === "defect" && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {defectTypes.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={defect === d.id}
                onClick={() => setDefect(d.id)}
                className={cx(
                  "min-h-12 rounded-xl border-2 font-semibold",
                  defect === d.id
                    ? "border-bad bg-red-50 text-bad"
                    : "border-slate-200",
                )}
              >
                {d.name}
              </button>
            ))}
          </div>
        )}
        <label className="mt-3 block">
          <span className="mb-1 block font-semibold">
            {t("shop.finish.memo")}
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="w-full rounded-xl border border-slate-300 p-3 text-lg"
          />
        </label>
        {error && (
          <div className="mt-3">
            <Alert tone="bad">{error}</Alert>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button type="button" size="lg" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="button" size="lg" onClick={save} disabled={pending}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </div>
  );
}
