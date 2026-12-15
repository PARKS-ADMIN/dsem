import { describe, expect, it } from "vitest";
import {
  DEFAULT_CALENDAR,
  addWorkdays,
  dailyWorkMinutes,
  isoWeekday,
  toKstDate,
  workMinutes,
} from "./calendar";

describe("근무 달력", () => {
  it("기본 하루 근무분은 480분", () => {
    expect(dailyWorkMinutes(DEFAULT_CALENDAR)).toBe(480);
  });

  it("요일 계산 (2026-12-15는 화요일)", () => {
    expect(isoWeekday("2026-12-15")).toBe(2);
    expect(isoWeekday("2026-12-20")).toBe(7);
  });

  it("근무일 더하기: 금요일 + 1근무일 = 월요일", () => {
    expect(addWorkdays("2026-12-18", 1, DEFAULT_CALENDAR)).toBe("2026-12-21");
  });

  it("근무일 빼기: 월요일 − 1근무일 = 금요일", () => {
    expect(addWorkdays("2026-12-21", -1, DEFAULT_CALENDAR)).toBe("2026-12-18");
  });

  it("0근무일: 토요일이면 다음 월요일", () => {
    expect(addWorkdays("2026-12-19", 0, DEFAULT_CALENDAR)).toBe("2026-12-21");
  });

  it("UTC 시각을 KST 날짜로", () => {
    expect(toKstDate("2026-12-15T15:30:00Z")).toBe("2026-12-16");
  });
});

describe("작업시간 (PRD 10.1)", () => {
  const cal = DEFAULT_CALENDAR;

  it("점심과 안 겹치면 그대로", () => {
    expect(workMinutes("2026-12-15T09:00:00+09:00", "2026-12-15T11:00:00+09:00", cal)).toBe(120);
  });

  it("점심시간 60분은 빠진다", () => {
    expect(workMinutes("2026-12-15T10:00:00+09:00", "2026-12-15T15:00:00+09:00", cal)).toBe(240);
  });

  it("점심 일부만 겹치면 겹친 만큼만", () => {
    expect(workMinutes("2026-12-15T12:30:00+09:00", "2026-12-15T14:00:00+09:00", cal)).toBe(60);
  });

  it("일시정지 분도 빠진다", () => {
    expect(workMinutes("2026-12-15T09:00:00+09:00", "2026-12-15T11:00:00+09:00", cal, 15)).toBe(105);
  });

  it("자정을 넘는 작업: 다음날 점심도 뺀다", () => {
    // 15일 20:00 ~ 16일 14:00 = 18시간, 16일 점심 60분 제외
    expect(workMinutes("2026-12-15T20:00:00+09:00", "2026-12-16T14:00:00+09:00", cal)).toBe(1020);
  });

  it("종료가 시작보다 앞이면 0", () => {
    expect(workMinutes("2026-12-15T11:00:00+09:00", "2026-12-15T09:00:00+09:00", cal)).toBe(0);
  });
});
