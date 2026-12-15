import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR as cal } from "./calendar";
import { loadLevel, loadTable, logAnomalies, overlapCount, pushFollowing, shiftBar, workdaysIn, type PlanBar } from "./worklogs";

// 2027-01-04 는 월요일. 시각은 KST(+09:00)
const kst = (d: string, hm: string) => new Date(`${d}T${hm}:00+09:00`).toISOString();

describe("logAnomalies", () => {
  const now = Date.parse(kst("2027-01-05", "10:00"));
  it("종료 누락: 시작한 날 근무 종료+30분이 지났는데 진행 중", () => {
    const r = logAnomalies([{ id: "a", workerId: "w", startedAt: kst("2027-01-04", "09:00"), endedAt: null }], now, cal);
    expect(r.get("a")).toContain("missing_end");
    expect(r.get("a")).toContain("over_12h");
  });
  it("오늘 시작한 진행 중 작업은 정상", () => {
    const r = logAnomalies([{ id: "a", workerId: "w", startedAt: kst("2027-01-05", "08:40"), endedAt: null }], now, cal);
    expect(r.get("a")).toBeUndefined();
  });
  it("근무 종료 30분 전후 경계", () => {
    const log = [{ id: "a", workerId: "w", startedAt: kst("2027-01-04", "13:00"), endedAt: null }];
    expect(logAnomalies(log, Date.parse(kst("2027-01-04", "18:00")), cal).get("a")).toBeUndefined();
    expect(logAnomalies(log, Date.parse(kst("2027-01-04", "18:01")), cal).get("a")).toEqual(["missing_end"]);
  });
  it("12시간 초과", () => {
    const r = logAnomalies([{ id: "a", workerId: "w", startedAt: kst("2027-01-04", "08:00"), endedAt: kst("2027-01-04", "20:01") }], now, cal);
    expect(r.get("a")).toEqual(["over_12h"]);
    const ok = logAnomalies([{ id: "a", workerId: "w", startedAt: kst("2027-01-04", "08:00"), endedAt: kst("2027-01-04", "20:00") }], now, cal);
    expect(ok.get("a")).toBeUndefined();
  });
  it("같은 작업자 겹침은 둘 다, 다른 작업자는 아님, 맞닿기는 겹침 아님", () => {
    const r = logAnomalies(
      [
        { id: "a", workerId: "w", startedAt: kst("2027-01-04", "09:00"), endedAt: kst("2027-01-04", "11:00") },
        { id: "b", workerId: "w", startedAt: kst("2027-01-04", "10:30"), endedAt: kst("2027-01-04", "12:00") },
        { id: "c", workerId: "w", startedAt: kst("2027-01-04", "12:00"), endedAt: kst("2027-01-04", "13:00") },
        { id: "d", workerId: "x", startedAt: kst("2027-01-04", "09:30"), endedAt: kst("2027-01-04", "10:00") },
      ],
      now,
      cal,
    );
    expect(r.get("a")).toEqual(["overlap"]);
    expect(r.get("b")).toEqual(["overlap"]);
    expect(r.get("c")).toBeUndefined();
    expect(r.get("d")).toBeUndefined();
  });
  it("종료 누락 기록은 겹침으로 세지 않는다", () => {
    const r = logAnomalies(
      [
        { id: "a", workerId: "w", startedAt: kst("2027-01-04", "09:00"), endedAt: null },
        { id: "b", workerId: "w", startedAt: kst("2027-01-05", "08:30"), endedAt: kst("2027-01-05", "09:00") },
      ],
      now,
      cal,
    );
    expect(r.get("a")).toEqual(["missing_end", "over_12h"]);
    expect(r.get("b")).toBeUndefined();
  });
  it("시각 수정됨", () => {
    const r = logAnomalies([{ id: "a", workerId: "w", startedAt: kst("2027-01-04", "09:00"), endedAt: kst("2027-01-04", "10:00"), timeEdited: true }], now, cal);
    expect(r.get("a")).toEqual(["time_edited"]);
  });
});

describe("loadTable", () => {
  it("근무일에 똑같이 나눠 하루 근무분(480)으로 %", () => {
    const t = loadTable(
      [
        { equipmentId: "e1", start: "2027-01-04", end: "2027-01-05", minutes: 960 },
        { equipmentId: "e1", start: "2027-01-05", end: "2027-01-05", minutes: 240 },
        { equipmentId: "e2", start: "2027-01-08", end: "2027-01-11", minutes: 960 }, // 금·월
      ],
      "2027-01-04",
      "2027-01-10",
      cal,
    );
    expect(t.get("e1")?.get("2027-01-04")?.pct).toBe(100);
    expect(t.get("e1")?.get("2027-01-05")?.pct).toBe(150);
    expect(t.get("e2")?.get("2027-01-08")?.pct).toBe(100);
    expect(t.get("e2")?.has("2027-01-11")).toBe(false); // 기간 밖
  });
  it("단계", () => {
    expect(loadLevel(0)).toBe("none");
    expect(loadLevel(79)).toBe("ok");
    expect(loadLevel(80)).toBe("warn");
    expect(loadLevel(100)).toBe("warn");
    expect(loadLevel(101)).toBe("over");
  });
  it("근무일 목록", () => {
    expect(workdaysIn("2027-01-08", "2027-01-11", cal)).toEqual(["2027-01-08", "2027-01-11"]);
  });
});

describe("shiftBar / pushFollowing", () => {
  it("근무일로 옮기고 기간 유지 (주말 건너뜀)", () => {
    expect(shiftBar("2027-01-06", "2027-01-07", 2, cal)).toEqual({ start: "2027-01-08", end: "2027-01-11" });
    expect(shiftBar("2027-01-06", "2027-01-07", -2, cal)).toEqual({ start: "2027-01-04", end: "2027-01-05" });
  });
  it("뒤 공정 중 겹치는 것만 밀고, 끝난 공정은 그대로", () => {
    const bars: PlanBar[] = [
      { id: "a", seq: 10, start: "2027-01-04", end: "2027-01-07" }, // 늘어남
      { id: "b", seq: 20, start: "2027-01-06", end: "2027-01-06", locked: true },
      { id: "c", seq: 30, start: "2027-01-07", end: "2027-01-08" },
      { id: "d", seq: 40, start: "2027-01-13", end: "2027-01-13" },
      { id: "e", seq: 50, start: "2027-01-11", end: "2027-01-11" },
    ];
    const moved = pushFollowing(bars, "a", cal);
    expect(moved).toEqual([
      { id: "c", seq: 30, start: "2027-01-08", end: "2027-01-11" },
      { id: "e", seq: 50, start: "2027-01-14", end: "2027-01-14" },
    ]);
    expect(overlapCount(bars, "a", cal)).toBe(2);
    expect(overlapCount(bars, "e", cal)).toBe(0);
  });
});
