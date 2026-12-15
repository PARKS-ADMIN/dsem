"use client";
/**
 * 현장 기록 오프라인 대기열 (PRD F2-7)
 * 와이파이가 끊겨 서버로 못 보낸 시작·일시정지·다시 시작·종료를 이 기기(localStorage)에 순서대로 저장했다가,
 * 연결되면 차례로 보낸다. 시작에는 clientEventId 가 있어 두 번 보내도 기록은 하나만 생긴다.
 */
import { finishWork, pauseWork, resumeWork, startWork } from "@/lib/actions/shop";

export type QueueKind = "start" | "pause" | "resume" | "finish";

export interface StartPayload {
  taskId: string;
  equipmentId: string | null;
  clientEventId: string;
  closeOpen: boolean;
  /** 화면에 보여 줄 정보 (서버로는 안 보냄) */
  view: { moldNo: string; processName: string; partName: string | null; equipmentName: string | null; closesLogId: string | null };
}
export interface RefPayload {
  logId: string | null;
  startEventId: string | null;
}
export interface FinishPayload extends RefPayload {
  result: "done" | "partial" | "defect";
  defectTypeId: string | null;
  inspectionValues: number[];
  note: string;
  photoPaths: string[];
}

export type QueueItem =
  | { id: string; kind: "start"; at: string; payload: StartPayload }
  | { id: string; kind: "pause" | "resume"; at: string; payload: RefPayload }
  | { id: string; kind: "finish"; at: string; payload: FinishPayload };

type Distribute<T> = T extends QueueItem ? Omit<T, "id" | "at"> : never;
export type NewItem = Distribute<QueueItem>;

const KEY = "dsem-shop-queue";
const EVENT = "dsem-queue-change";

export function readQueue(): QueueItem[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function writeQueue(q: QueueItem[]) {
  localStorage.setItem(KEY, JSON.stringify(q));
  window.dispatchEvent(new Event(EVENT));
}

export function onQueueChange(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", fn);
  };
}

/** 서버에 닿지 못한 오류인가 (서버가 돌려준 업무 오류와 구분) */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const m = String((e as Error)?.message ?? e);
  return e instanceof TypeError || /fetch|network|load failed|connection/i.test(m);
}

async function call(item: Omit<QueueItem, "id">): Promise<{ ok?: boolean; error?: string; needClose?: boolean }> {
  switch (item.kind) {
    case "start": {
      const { view: _view, ...p } = item.payload as StartPayload;
      void _view;
      return startWork({ ...p, at: item.at });
    }
    case "pause":
      return pauseWork({ ...(item.payload as RefPayload), at: item.at });
    case "resume":
      return resumeWork({ ...(item.payload as RefPayload), at: item.at });
    case "finish": {
      const p = item.payload as FinishPayload;
      return finishWork({ ...p, at: item.at, editedStart: null, editedEnd: null, editReason: "" });
    }
  }
}

/**
 * 보내 보고, 연결이 안 되면 대기열에 넣는다. 대기열에 이미 밀린 기록이 있으면 순서를 지키려고 바로 대기열 뒤에 붙인다.
 * 돌려주는 값: queued=true 면 기기에 저장됨. 아니면 서버 결과.
 */
export async function sendOrQueue(item: NewItem): Promise<{ queued?: boolean; ok?: boolean; error?: string; needClose?: boolean }> {
  const full = { ...item, id: crypto.randomUUID(), at: new Date().toISOString() } as QueueItem;
  if (readQueue().length > 0 || (typeof navigator !== "undefined" && !navigator.onLine)) {
    writeQueue([...readQueue(), full]);
    return { queued: true };
  }
  try {
    return await call(full);
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    writeQueue([...readQueue(), full]);
    return { queued: true };
  }
}

let flushing = false;

/** 대기열을 순서대로 보낸다. 연결이 다시 끊기면 멈춘다. 서버가 거절한 기록은 빼고 그 이유를 돌려준다 */
export async function flushQueue(): Promise<{ sent: number; errors: string[]; left: number }> {
  if (flushing) return { sent: 0, errors: [], left: readQueue().length };
  flushing = true;
  let sent = 0;
  const errors: string[] = [];
  try {
    for (;;) {
      const q = readQueue();
      if (q.length === 0) break;
      const item = q[0];
      let r: Awaited<ReturnType<typeof call>>;
      try {
        r = await call(item.kind === "start" ? { ...item, payload: { ...item.payload, closeOpen: true } } : item);
      } catch (e) {
        if (isNetworkError(e)) break;
        r = { error: String((e as Error)?.message ?? e) };
      }
      if (r.error) errors.push(r.error);
      else sent++;
      writeQueue(readQueue().filter((x) => x.id !== item.id));
    }
  } finally {
    flushing = false;
  }
  return { sent, errors, left: readQueue().length };
}

/**
 * 대기열로 본 '지금 진행 중' 상태 (화면 표시용)
 * - pendingStart: 아직 서버에 안 간 시작 (그 뒤 종료가 대기열에 없을 때)
 * - closedLogIds: 대기열의 시작·종료 때문에 이미 끝난 것으로 볼 서버 기록
 * - paused: 마지막 일시정지/다시 시작 상태 (대기열 기준, 없으면 null)
 */
export function queueView(q: QueueItem[]) {
  let pendingStart: (QueueItem & { kind: "start" }) | null = null;
  const closedLogIds = new Set<string>();
  let paused: { since: string } | null | undefined = undefined;
  for (const it of q) {
    if (it.kind === "start") {
      if (it.payload.view.closesLogId) closedLogIds.add(it.payload.view.closesLogId);
      if (pendingStart) closedLogIds.add(`event:${pendingStart.payload.clientEventId}`);
      pendingStart = it;
      paused = null;
    } else if (it.kind === "finish") {
      if (it.payload.logId) closedLogIds.add(it.payload.logId);
      if (pendingStart && it.payload.startEventId === pendingStart.payload.clientEventId) pendingStart = null;
      paused = null;
    } else if (it.kind === "pause") paused = { since: it.at };
    else if (it.kind === "resume") paused = null;
  }
  return { pendingStart, closedLogIds, paused };
}
