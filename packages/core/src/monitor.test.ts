import { describe, expect, it } from "vitest";
import { inThisWeek, stageCell } from "./monitor";

const T = "2026-12-16";
describe("stageCell", () => {
  it("공정이 없으면 빈칸", () => {
    expect(stageCell([], T)).toBeNull();
    expect(stageCell([{ status: "cancelled", plannedEnd: null }], T)).toBeNull();
  });
  it("전부 완료면 초록 (늦게 끝났어도)", () => {
    expect(stageCell([{ status: "done", plannedEnd: "2026-12-01" }, { status: "cancelled", plannedEnd: null }], T)).toBe("done");
  });
  it("계획 종료일이 지났는데 안 끝나면 빨강 — 진행 중이어도", () => {
    expect(stageCell([{ status: "in_progress", plannedEnd: "2026-12-15" }], T)).toBe("late");
    expect(stageCell([{ status: "done", plannedEnd: "2026-12-10" }, { status: "waiting", plannedEnd: "2026-12-15" }], T)).toBe("late");
  });
  it("오늘이 종료일이면 아직 지연 아님", () => {
    expect(stageCell([{ status: "in_progress", plannedEnd: T }], T)).toBe("active");
  });
  it("일시정지도 진행으로 본다", () => {
    expect(stageCell([{ status: "paused", plannedEnd: null }, { status: "waiting", plannedEnd: null }], T)).toBe("active");
  });
  it("나머지는 대기", () => {
    expect(stageCell([{ status: "waiting", plannedEnd: "2026-12-20" }, { status: "done", plannedEnd: null }], T)).toBe("waiting");
  });
});

describe("inThisWeek", () => {
  it("월요일~일요일", () => {
    // 2026-12-16 은 수요일 → 12-14(월)~12-20(일)
    expect(inThisWeek("2026-12-14", T)).toBe(true);
    expect(inThisWeek("2026-12-20", T)).toBe(true);
    expect(inThisWeek("2026-12-13", T)).toBe(false);
    expect(inThisWeek("2026-12-21", T)).toBe(false);
  });
});
