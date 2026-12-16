import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR } from "./calendar";
import { kstMs } from "./equipment";
import { equipmentAlerts, moldAlerts, openLogAlerts, type AlertMold } from "./notifications";

const mold = (p: Partial<AlertMold>): AlertMold => ({
  id: "m1", mold_no: "DS-1", due_date: "2026-12-18", expected_finish: null, progress_pct: 50, signal: "yellow", status: "machining", manager_user_id: "u9", ...p,
});

describe("moldAlerts", () => {
  const today = "2026-12-16";
  it("납기 3일 안 + 진척 90% 미만이면 납기 임박", () => {
    const a = moldAlerts([mold({})], today);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ type: "mold_due_soon", ref: "m1:2026-12-18", link: "/molds/m1", alsoUserId: "u9", params: { due: "12/18", progress: 50 } });
  });
  it("3일 당일까지 포함, 4일 뒤·90% 이상·끝난 금형은 제외", () => {
    expect(moldAlerts([mold({ due_date: "2026-12-19" })], today)).toHaveLength(1);
    expect(moldAlerts([mold({ due_date: "2026-12-20" })], today)).toHaveLength(0);
    expect(moldAlerts([mold({ progress_pct: 90 })], today)).toHaveLength(0);
    expect(moldAlerts([mold({ status: "done" })], today)).toHaveLength(0);
    expect(moldAlerts([mold({ due_date: null })], today)).toHaveLength(0);
  });
  it("빨간 신호등은 지연 (납기 임박과 겹치지 않음)", () => {
    const a = moldAlerts([mold({ signal: "red", expected_finish: "2026-12-24" })], today);
    expect(a).toEqual([expect.objectContaining({ type: "mold_late", params: { moldNo: "DS-1", due: "12/18", expected: "12/24" } })]);
  });
  it("납기가 바뀌면 열쇠가 달라 다시 알린다", () => {
    expect(moldAlerts([mold({ due_date: "2026-12-17" })], today)[0].ref).not.toBe(moldAlerts([mold({})], today)[0].ref);
  });
});

describe("openLogAlerts", () => {
  const started = new Date(kstMs("2026-12-16", 9 * 60)).toISOString();
  const log = { id: "l1", started_at: started, workerName: "김", moldNo: "DS-1" };
  it("근무 종료(17:30) + 30분 전에는 알리지 않는다", () => {
    expect(openLogAlerts([log], DEFAULT_CALENDAR, kstMs("2026-12-16", 17 * 60 + 59))).toHaveLength(0);
  });
  it("18:00 이 지나면 알린다", () => {
    const a = openLogAlerts([log], DEFAULT_CALENDAR, kstMs("2026-12-16", 18 * 60 + 1));
    expect(a).toEqual([{ type: "log_open", ref: "l1", link: "/work-logs?date=2026-12-16", params: { worker: "김", moldNo: "DS-1", day: "12/16" } }]);
  });
});

describe("equipmentAlerts", () => {
  const now = kstMs("2026-12-16", 10 * 60);
  const since = new Date(now - 31 * 60_000).toISOString();
  it("30분 넘게 정지면 알린다", () => {
    const a = equipmentAlerts([{ id: "e1", name: "MCT 1호기", state: "stopped", stoppedSince: since }], now);
    expect(a).toEqual([{ type: "equipment_stop", ref: `e1:${since}`, link: "/equipment/e1", params: { name: "MCT 1호기", minutes: 31 } }]);
  });
  it("29분이거나 정지가 아니면 알리지 않는다", () => {
    const s29 = new Date(now - 29 * 60_000).toISOString();
    expect(equipmentAlerts([{ id: "e1", name: "x", state: "stopped", stoppedSince: s29 }], now)).toHaveLength(0);
    expect(equipmentAlerts([{ id: "e1", name: "x", state: "idle", stoppedSince: since }], now)).toHaveLength(0);
  });
});
