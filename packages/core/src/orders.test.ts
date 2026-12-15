import { describe, expect, it } from "vitest";
import { allocationDiff, dDayLabel, daysBetween, parseAmount, parsePartRows, parseTsv, partSourceFrom, vatOf } from "./orders";

describe("부가세·배분", () => {
  it("부가세는 10%, 원 미만 버림", () => {
    expect(vatOf(100_000_000)).toBe(10_000_000);
    expect(vatOf(12_345)).toBe(1_234);
    expect(vatOf(0)).toBe(0);
    expect(vatOf(-5)).toBe(0);
  });
  it("금형별 금액 합과 수주금액 차이", () => {
    expect(allocationDiff(100, [40, 30, 30])).toBe(0);
    expect(allocationDiff(100, [40, 30])).toBe(-30);
    expect(allocationDiff(100, [60, 60])).toBe(20);
  });
  it("금액 글자 읽기", () => {
    expect(parseAmount("1,234,000")).toBe(1_234_000);
    expect(parseAmount("5,000원")).toBe(5000);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
});

describe("엑셀 붙여넣기", () => {
  it("탭·줄바꿈으로 나누고 빈 줄은 버린다", () => {
    expect(parseTsv("a\tb\r\nc\td\n\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
  it("따옴표로 감싼 칸 안의 줄바꿈·따옴표", () => {
    expect(parseTsv('"두 줄\n메모"\t"그는 ""좋다"""\nx\ty')).toEqual([
      ["두 줄\n메모", '그는 "좋다"'],
      ["x", "y"],
    ]);
  });
  it("파트리스트: 제목 줄 건너뛰기, 수량·구분 읽기", () => {
    const text = "부품번호\t부품명\t재질\t규격\t수량\t구분\nP-01\t펀치\tSKD11\t50x50x80\t2\t내작\nP-02\t가이드포스트\tSUJ2\tØ32x200\t4\t구매\nP-03\t열처리 블록\tSKD61\t\t1,000\t외주";
    const rows = parsePartRows(text);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ part_no: "P-01", name: "펀치", material: "SKD11", spec: "50x50x80", qty: 2, source: "make" });
    expect(rows[1].source).toBe("buy");
    expect(rows[2]).toMatchObject({ qty: 1000, source: "outsource", spec: "" });
  });
  it("파트리스트: 열이 하나면 부품명, 수량 없으면 1", () => {
    expect(parsePartRows("다이 플레이트\n상형")).toEqual([
      { part_no: "", name: "다이 플레이트", material: "", spec: "", qty: 1, source: "make" },
      { part_no: "", name: "상형", material: "", spec: "", qty: 1, source: "make" },
    ]);
    expect(parsePartRows("P1\t펀치\t\t\t\t")[0].qty).toBe(1);
  });
  it("파트리스트: 부품명이 빈 줄은 버린다", () => {
    expect(parsePartRows("P1\t\tSKD11\nP2\t펀치")).toHaveLength(1);
  });
  it("30행 붙여넣기", () => {
    const text = Array.from({ length: 30 }, (_, i) => `P-${i + 1}\t부품${i + 1}\tSKD11\t\t1\t내작`).join("\n");
    expect(parsePartRows(text)).toHaveLength(30);
  });
  it("구분 글자", () => {
    expect(partSourceFrom("표준품")).toBe("buy");
    expect(partSourceFrom("외주가공")).toBe("outsource");
    expect(partSourceFrom("")).toBe("make");
  });
});

describe("납기 D-day", () => {
  it("남은 날 계산", () => {
    expect(daysBetween("2026-12-15", "2026-12-18")).toBe(3);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(dDayLabel("2026-12-15", "2026-12-15")).toBe("D-day");
    expect(dDayLabel("2026-12-15", "2026-12-20")).toBe("D-5");
    expect(dDayLabel("2026-12-15", "2026-12-13")).toBe("D+2");
  });
});
