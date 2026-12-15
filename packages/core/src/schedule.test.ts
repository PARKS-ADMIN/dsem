import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR as cal } from "./calendar";
import { backSchedule, durationDays, expectedFinish, moldMetrics, progressPct, signalOf, spreadMinutes, workdaysBetween, type TaskForCalc } from "./schedule";

// 2027-01-04 는 월요일
const task = (p: Partial<TaskForCalc>): TaskForCalc => ({
  seq: 10, status: "waiting", plannedMinutes: 480, actualMinutes: 0, isOutsourced: false, plannedStart: null, plannedEnd: null, ...p,
});

describe("durationDays", () => {
  it("하루 480분 기준 올림, 최소 1일", () => {
    expect(durationDays(0, cal)).toBe(1);
    expect(durationDays(480, cal)).toBe(1);
    expect(durationDays(481, cal)).toBe(2);
    expect(durationDays(1440, cal)).toBe(3);
  });
});

describe("workdaysBetween", () => {
  it("주말을 건너뛴다", () => {
    expect(workdaysBetween("2027-01-08", "2027-01-11", cal)).toBe(1); // 금 → 월
    expect(workdaysBetween("2027-01-11", "2027-01-08", cal)).toBe(-1);
    expect(workdaysBetween("2027-01-04", "2027-01-04", cal)).toBe(0);
  });
});

describe("backSchedule (10.6)", () => {
  it("납기 − 여유 2근무일에서 거꾸로 배치하고 주말을 건너뛴다", () => {
    // 납기 2027-01-29(금) → 마지막 종료 01-27(수)
    const r = backSchedule(
      [
        { key: "a", minutes: 960, gapDays: 0 }, // 2일
        { key: "b", minutes: 480, gapDays: 1 }, // 1일, 앞 공정과 1일 간격
        { key: "c", minutes: 480, gapDays: 0 },
      ],
      "2027-01-29",
      "2027-01-04",
      cal,
      2,
    );
    expect(r.forward).toBe(false);
    expect(r.steps.map((s) => [s.start, s.end])).toEqual([
      ["2027-01-21", "2027-01-22"],
      ["2027-01-26", "2027-01-26"], // 25(월) 은 간격
      ["2027-01-27", "2027-01-27"],
    ]);
    expect(r.late).toBe(false);
  });

  it("역산 시작일이 지났으면 오늘부터 앞으로 배치하고 늦음을 알린다", () => {
    const r = backSchedule(
      [
        { key: "a", minutes: 2400, gapDays: 0 }, // 5일
        { key: "b", minutes: 2400, gapDays: 0 },
      ],
      "2027-01-08",
      "2027-01-06",
      cal,
      0,
    );
    expect(r.forward).toBe(true);
    expect(r.steps[0]).toMatchObject({ start: "2027-01-06", end: "2027-01-12" });
    expect(r.steps[1]).toMatchObject({ start: "2027-01-13", end: "2027-01-19" });
    expect(r.late).toBe(true);
  });

  it("납기가 주말이고 여유 0일이면 앞 금요일에 끝낸다", () => {
    const r = backSchedule([{ key: "a", minutes: 480, gapDays: 0 }], "2027-01-10", "2027-01-04", cal, 0);
    expect(r.steps[0].end).toBe("2027-01-08");
  });
});

describe("progressPct (10.2)", () => {
  it("완료 공정 계획시간 + 진행 중 공정 min(실적, 계획)", () => {
    const tasks = [
      task({ status: "done", plannedMinutes: 600, actualMinutes: 700 }),
      task({ status: "in_progress", plannedMinutes: 400, actualMinutes: 100 }),
      task({ status: "waiting", plannedMinutes: 1000 }),
      task({ status: "cancelled", plannedMinutes: 5000 }),
    ];
    expect(progressPct(tasks)).toBe(35);
  });
  it("계획시간 없는 외주 공정은 480분", () => {
    expect(progressPct([task({ status: "done", plannedMinutes: null, isOutsourced: true }), task({ plannedMinutes: 480 })])).toBe(50);
  });
  it("실적이 계획보다 커도 진행 중이면 계획시간까지만", () => {
    expect(progressPct([task({ status: "in_progress", plannedMinutes: 100, actualMinutes: 900 }), task({ plannedMinutes: 100 })])).toBe(50);
  });
});

describe("expectedFinish (10.2)", () => {
  it("계획 종료일이 지난 공정을 오늘부터 다시 잡고 뒤 공정을 민다", () => {
    const tasks = [
      task({ seq: 10, status: "in_progress", plannedMinutes: 960, actualMinutes: 480, plannedStart: "2027-01-04", plannedEnd: "2027-01-05" }),
      task({ seq: 20, plannedMinutes: 480, plannedStart: "2027-01-06", plannedEnd: "2027-01-06" }),
    ];
    // 오늘 01-07(목): 첫 공정 남은 480분 → 01-08 종료 (3근무일 밀림), 둘째 공정 01-06 → 01-11
    expect(expectedFinish(tasks, "2027-01-07", cal)).toBe("2027-01-11");
  });
  it("늦은 공정이 없으면 마지막 계획 종료일", () => {
    const tasks = [task({ plannedStart: "2027-01-04", plannedEnd: "2027-01-05" }), task({ seq: 20, plannedStart: "2027-01-06", plannedEnd: "2027-01-12" })];
    expect(expectedFinish(tasks, "2027-01-04", cal)).toBe("2027-01-12");
  });
});

describe("signalOf (10.3)", () => {
  const base = { today: "2027-01-04", cal, finished: false };
  it("예상 완료 > 납기 → 빨강", () => {
    expect(signalOf({ ...base, tasks: [task({})], due: "2027-01-20", progress: 0, expected: "2027-01-21" })).toBe("red");
  });
  it("납기 지남 → 빨강", () => {
    expect(signalOf({ ...base, tasks: [], due: "2027-01-01", progress: 0, expected: null })).toBe("red");
  });
  it("3근무일 이내 + 진척 90% 미만 → 노랑", () => {
    expect(signalOf({ ...base, tasks: [task({})], due: "2027-01-07", progress: 50, expected: "2027-01-06" })).toBe("yellow");
  });
  it("계획 종료가 지난 미완료 공정 → 노랑", () => {
    expect(signalOf({ ...base, tasks: [task({ plannedEnd: "2027-01-01" })], due: "2027-02-01", progress: 0, expected: "2027-01-10" })).toBe("yellow");
  });
  it("그 밖에 초록, 공정 없으면 회색(null)", () => {
    expect(signalOf({ ...base, tasks: [task({})], due: "2027-02-01", progress: 0, expected: "2027-01-20" })).toBe("green");
    expect(signalOf({ ...base, tasks: [], due: "2027-02-01", progress: 0, expected: null })).toBeNull();
  });
  it("moldMetrics: 끝난 금형은 100%·초록", () => {
    expect(moldMetrics([task({})], "2027-01-01", "2027-01-04", cal, true)).toEqual({ progress: 100, expected: null, signal: "green" });
  });
});

describe("spreadMinutes (10.7)", () => {
  it("근무일에 똑같이 나눈다", () => {
    const m = spreadMinutes("2027-01-08", "2027-01-11", 960, cal); // 금, (토, 일), 월
    expect([...m.entries()]).toEqual([["2027-01-08", 480], ["2027-01-11", 480]]);
  });
});
