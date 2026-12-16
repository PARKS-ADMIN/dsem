import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR } from "./calendar";
import {
  dayRange,
  dayTimeline,
  downtimeRanking,
  equipmentState,
  eventRunIntervals,
  inWorkHours,
  kstMs,
  logIntervals,
  mergeIntervals,
  moldStatusForStage,
  rateBuckets,
  runMinutesOnDay,
  subtractIntervals,
  timelineAxis,
  utilizationPct,
} from "./equipment";

const cal = DEFAULT_CALENDAR; // 08:30~17:30, 점심 12~13, 월~금 → 480분
const D = "2026-12-16"; // 수요일
const at = (hhmm: string, date = D) => {
  const [h, m] = hhmm.split(":").map(Number);
  return kstMs(date, h * 60 + m);
};
const iso = (hhmm: string, date = D) => new Date(at(hhmm, date)).toISOString();

describe("구간 계산", () => {
  it("합치기·빼기", () => {
    expect(mergeIntervals([{ start: 5, end: 10 }, { start: 0, end: 6 }, { start: 20, end: 30 }])).toEqual([
      { start: 0, end: 10 },
      { start: 20, end: 30 },
    ]);
    expect(subtractIntervals([{ start: 0, end: 100 }], [{ start: 10, end: 20 }, { start: 90, end: 200 }])).toEqual([
      { start: 0, end: 10 },
      { start: 20, end: 90 },
    ]);
  });

  it("작업일보 구간 = 시작~종료 − 일시정지, 진행 중이면 지금까지", () => {
    const r = logIntervals(iso("09:00"), null, [{ paused_at: iso("10:00"), resumed_at: iso("10:30") }], at("11:00"));
    expect(r).toEqual([
      { start: at("09:00"), end: at("10:00") },
      { start: at("10:30"), end: at("11:00") },
    ]);
    // 일시정지 중이면 정지 시각까지
    expect(logIntervals(iso("09:00"), null, [{ paused_at: iso("10:00"), resumed_at: null }], at("11:00"))).toEqual([
      { start: at("09:00"), end: at("10:00") },
    ]);
  });
});

describe("수신 이벤트 → RUN 구간", () => {
  it("RUN~STOP, COUNT 무시, 마지막 RUN 은 끝까지", () => {
    const ev = [
      { event: "RUN" as const, at: at("09:00") },
      { event: "COUNT" as const, at: at("09:30") },
      { event: "STOP" as const, at: at("10:00") },
      { event: "RUN" as const, at: at("11:00") },
    ];
    expect(eventRunIntervals(ev, null, dayRange(D).start, at("12:00"))).toEqual([
      { start: at("09:00"), end: at("10:00") },
      { start: at("11:00"), end: at("12:00") },
    ]);
  });
  it("전날부터 돌던 설비는 자정부터 가동", () => {
    const r = eventRunIntervals([{ event: "IDLE", at: at("02:00") }], "RUN", dayRange(D).start, dayRange(D).end);
    expect(r).toEqual([{ start: dayRange(D).start, end: at("02:00") }]);
  });
});

describe("하루 가동시간·가동률 (PRD 10.5)", () => {
  it("이벤트가 없으면 작업일보 합(점심 제외, 겹침은 한 번)", () => {
    const logs = [
      { start: at("09:00"), end: at("13:00") }, // 점심 1시간 빠져 180
      { start: at("11:00"), end: at("12:00") }, // 겹침 → 추가 없음
    ];
    expect(runMinutesOnDay(D, { logs, events: [], hasEvents: false }, cal)).toEqual({ minutes: 180, source: "work_log" });
  });
  it("이벤트가 있으면 이벤트 우선", () => {
    const r = runMinutesOnDay(D, { logs: [{ start: at("09:00"), end: at("17:00") }], events: [{ start: at("09:00"), end: at("10:00") }], hasEvents: true }, cal);
    expect(r).toEqual({ minutes: 60, source: "api" });
  });
  it("자정을 넘는 작업은 날짜별로 나뉜다", () => {
    const logs = [{ start: at("22:00"), end: at("02:00", "2026-12-17") }];
    expect(runMinutesOnDay(D, { logs, events: [], hasEvents: false }, cal).minutes).toBe(120);
    expect(runMinutesOnDay("2026-12-17", { logs, events: [], hasEvents: false }, cal).minutes).toBe(120);
  });
  it("가동률: 쉬는 날은 null, 잔업은 100 초과", () => {
    expect(utilizationPct(240, 480)).toBe(50);
    expect(utilizationPct(600, 480)).toBe(125);
    expect(utilizationPct(100, 0)).toBeNull();
  });
});

describe("지금 상태 (S50)", () => {
  const base = { openDowntime: false, openLogs: [], api: null, nowMs: at("10:00"), cal };
  it("비가동 등록 > API > 작업일보 > 근무시간", () => {
    expect(equipmentState({ ...base, openDowntime: true, openLogs: [{ paused: false }] })).toEqual({ state: "stopped", source: "manual" });
    expect(equipmentState({ ...base, api: { event: "STOP", at: at("09:50") }, openLogs: [{ paused: false }] })).toEqual({ state: "stopped", source: "api" });
    expect(equipmentState({ ...base, api: { event: "RUN", at: at("21:00", "2026-12-15") - 3_600_000 }, openLogs: [{ paused: true }] })).toEqual({ state: "idle", source: "work_log" });
    expect(equipmentState({ ...base, openLogs: [{ paused: true }, { paused: false }] })).toEqual({ state: "running", source: "work_log" });
    expect(equipmentState(base)).toEqual({ state: "idle", source: null });
    expect(equipmentState({ ...base, nowMs: at("20:00") })).toEqual({ state: "off", source: null });
  });
  it("근무시간 판단 (토요일은 쉼)", () => {
    expect(inWorkHours(at("08:30"), cal)).toBe(true);
    expect(inWorkHours(at("17:30"), cal)).toBe(false);
    expect(inWorkHours(at("10:00", "2026-12-19"), cal)).toBe(false);
  });
});

describe("타임라인·사유 순위", () => {
  it("비가동과 겹친 가동은 비가동으로", () => {
    const segs = dayTimeline([{ start: at("09:00"), end: at("11:00") }], [{ start: at("10:00"), end: at("10:30") }], dayRange(D).start, at("12:00"));
    expect(segs.map((s) => s.kind)).toEqual(["run", "stop", "run"]);
  });
  it("축은 근무 1시간 전후, 정시", () => {
    const ax = timelineAxis(D, cal, []);
    expect(ax).toEqual({ start: at("07:00"), end: at("19:00") });
    expect(timelineAxis(D, cal, [{ start: at("05:10"), end: at("06:00") }]).start).toBe(at("05:00"));
  });
  it("사유별 합계 많은 순", () => {
    const r = downtimeRanking(
      [
        { reason: "고장", start: at("09:00"), end: at("10:00") },
        { reason: "자재대기", start: at("10:00"), end: at("12:00") },
        { reason: "고장", start: at("13:00"), end: at("13:30") },
      ],
      dayRange(D).start,
      dayRange(D).end,
    );
    expect(r).toEqual([
      { reason: "자재대기", minutes: 120 },
      { reason: "고장", minutes: 90 },
    ]);
  });
});

describe("기간별 가동률 막대", () => {
  it("일 14칸, 주 8칸(월요일 시작), 월 6칸", () => {
    const per = new Map([[D, 240]]);
    const days = rateBuckets("day", D, per, cal);
    expect(days).toHaveLength(14);
    expect(days[13]).toMatchObject({ from: D, run: 240, load: 480, pct: 50 });
    const weeks = rateBuckets("week", D, per, cal);
    expect(weeks).toHaveLength(8);
    expect(weeks[7]).toMatchObject({ from: "2026-12-14", to: D, run: 240, load: 480 * 3 });
    const months = rateBuckets("month", D, per, cal);
    expect(months.map((m) => m.from)).toEqual(["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(months[4].to).toBe("2026-11-30");
  });
});

it("공정 단계 → 금형 상태", () => {
  expect(moldStatusForStage("machining")).toBe("machining");
  expect(moldStatusForStage("material")).toBeNull();
});
