import { describe, expect, it } from "vitest";
import { aiPeriod, matchName, periodText, resolvePeriod, similarity, weekdayOf } from "./ai";

describe("aiPeriod", () => {
  const today = "2026-12-16"; // 수요일
  it("주는 월~일", () => {
    expect(weekdayOf(today)).toBe(3);
    expect(aiPeriod("this_week", today)).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(aiPeriod("last_week", today)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(aiPeriod("next_week", today)).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(aiPeriod("this_week", "2026-12-20")).toEqual({ from: "2026-12-14", to: "2026-12-20" }); // 일요일
  });
  it("어제·달·분기·해", () => {
    expect(aiPeriod("yesterday", "2027-01-01")).toEqual({ from: "2026-12-31", to: "2026-12-31" });
    expect(aiPeriod("last_month", "2027-01-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(aiPeriod("next_month", today)).toEqual({ from: "2027-01-01", to: "2027-01-31" });
    expect(aiPeriod("this_month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(aiPeriod("this_quarter", today)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(aiPeriod("this_year", today)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });
  it("resolvePeriod: 낱말 > 날짜, 거꾸로면 바꿈, 하나만 있으면 하루", () => {
    expect(resolvePeriod({ period: "today" }, today)).toEqual({ from: today, to: today });
    expect(resolvePeriod({ from: "2026-12-20", to: "2026-12-01" }, today)).toEqual({ from: "2026-12-01", to: "2026-12-20" });
    expect(resolvePeriod({ from: "2026-12-05" }, today)).toEqual({ from: "2026-12-05", to: "2026-12-05" });
    expect(resolvePeriod({ period: "nonsense" }, today)).toBeNull();
    expect(resolvePeriod({ from: "12/05" }, today)).toBeNull();
  });
  it("periodText", () => {
    expect(periodText({ from: "2026-12-14", to: "2026-12-20" })).toBe("12/14~12/20");
    expect(periodText({ from: "2026-12-14", to: "2026-12-14" })).toBe("12/14");
    expect(periodText({ from: "2026-12-01", to: "2027-01-31" })).toBe("2026-12-01~2027-01-31");
  });
});

describe("matchName", () => {
  const eq = [{ name: "MCT 3호기" }, { name: "와이어 3호기" }, { name: "MCT 1호기" }, { name: "T/O 프레스 1호기" }];
  it("여러 개면 되묻기", () => {
    const m = matchName("3호기", eq);
    expect(m.kind).toBe("many");
    if (m.kind === "many") expect(m.items.map((i) => i.name)).toEqual(["MCT 3호기", "와이어 3호기"]);
  });
  it("정확히 같으면 하나 (띄어쓰기·대소문자 무시)", () => {
    expect(matchName("mct3호기", eq)).toEqual({ kind: "one", item: { name: "MCT 3호기" } });
  });
  it("부분 이름 하나면 바로", () => {
    expect(matchName("현대", [{ name: "현대자동차" }, { name: "기아" }])).toEqual({ kind: "one", item: { name: "현대자동차" } });
    expect(matchName("(주)대한열처리", [{ name: "대한열처리" }])).toEqual({ kind: "one", item: { name: "대한열처리" } });
  });
  it("비슷한 이름 / 없음", () => {
    expect(matchName("김철수", [{ name: "김철수" }, { name: "이영희" }]).kind).toBe("one");
    expect(matchName("김철구", [{ name: "김철수" }, { name: "이영희" }]).kind).toBe("one");
    expect(matchName("박지성", [{ name: "김철수" }]).kind).toBe("none");
    expect(similarity("abc", "abc")).toBe(1);
  });
});
