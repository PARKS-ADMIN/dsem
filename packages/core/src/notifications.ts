/**
 * 시간이 지나서 생기는 알림 판단 (PRD 7.13 S101, D-071).
 * 화면 문구는 앱이 ko.json 으로 만든다. 여기서는 "무엇을 왜 알릴지"만 정한다.
 */
import { addDays, hhmmToMinutes, toKstDate, type WorkCalendar } from "./calendar";
import { kstMs } from "./equipment";

export type AlertType = "mold_due_soon" | "mold_late" | "log_open" | "equipment_stop";

export interface Alert {
  type: AlertType;
  /** 같은 일로 두 번 알리지 않기 위한 열쇠 */
  ref: string;
  link: string;
  /** 문구에 넣을 값 */
  params: Record<string, string | number>;
  /** 금형 담당자(사용자)도 받는다 */
  alsoUserId?: string | null;
}

export interface AlertMold {
  id: string;
  mold_no: string;
  due_date: string | null;
  expected_finish: string | null;
  progress_pct: number | null;
  signal: "green" | "yellow" | "red" | null;
  status: string;
  manager_user_id: string | null;
}

export interface AlertOpenLog {
  id: string;
  started_at: string;
  workerName: string;
  moldNo: string;
}

export interface AlertEquipment {
  id: string;
  name: string;
  state: "running" | "idle" | "stopped" | "off";
  stoppedSince: string | null;
}

export const DUE_SOON_DAYS = 3;
export const DUE_SOON_PROGRESS = 90;
export const LOG_OPEN_GRACE_MIN = 30;
export const STOP_ALERT_MIN = 30;

const CLOSED = new Set(["done", "delivered", "cancelled"]);
const mmdd = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}`;

export function moldAlerts(molds: AlertMold[], today: string): Alert[] {
  const out: Alert[] = [];
  const soonEnd = addDays(today, DUE_SOON_DAYS);
  for (const m of molds) {
    if (CLOSED.has(m.status) || !m.due_date) continue;
    const progress = Math.round(Number(m.progress_pct ?? 0));
    const base = { link: `/molds/${m.id}`, alsoUserId: m.manager_user_id };
    if (m.signal === "red") {
      out.push({
        ...base,
        type: "mold_late",
        ref: `${m.id}:${m.due_date}`,
        params: { moldNo: m.mold_no, due: mmdd(m.due_date), expected: m.expected_finish ? mmdd(m.expected_finish) : "-" },
      });
    } else if (m.due_date >= today && m.due_date <= soonEnd && progress < DUE_SOON_PROGRESS) {
      out.push({
        ...base,
        type: "mold_due_soon",
        ref: `${m.id}:${m.due_date}`,
        params: { moldNo: m.mold_no, due: mmdd(m.due_date), progress },
      });
    }
  }
  return out;
}

/** 시작한 날의 근무 종료 + 30분이 지나도 안 끝난 작업 */
export function openLogAlerts(logs: AlertOpenLog[], cal: WorkCalendar, nowMs: number): Alert[] {
  const endMin = hhmmToMinutes(cal.workEnd) + LOG_OPEN_GRACE_MIN;
  return logs
    .filter((l) => nowMs > kstMs(toKstDate(l.started_at), endMin))
    .map((l) => {
      const day = toKstDate(l.started_at);
      return { type: "log_open" as const, ref: l.id, link: `/work-logs?date=${day}`, params: { worker: l.workerName, moldNo: l.moldNo, day: mmdd(day) } };
    });
}

/** 30분 넘게 멈춘 설비 (멈춘 시점마다 한 번) */
export function equipmentAlerts(cards: AlertEquipment[], nowMs: number): Alert[] {
  return cards
    .filter((c) => c.state === "stopped" && c.stoppedSince && nowMs - Date.parse(c.stoppedSince) >= STOP_ALERT_MIN * 60_000)
    .map((c) => ({
      type: "equipment_stop" as const,
      ref: `${c.id}:${c.stoppedSince}`,
      link: `/equipment/${c.id}`,
      params: { name: c.name, minutes: Math.floor((nowMs - Date.parse(c.stoppedSince!)) / 60_000) },
    }));
}
