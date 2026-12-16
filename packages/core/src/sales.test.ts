import { describe, expect, it } from "vitest";
import {
  agingBucket,
  allocationErrors,
  autoAllocate,
  monthlySales,
  monthsBack,
  orderBacklog,
  parseLooseAmount,
  parseLooseDate,
  parseOrderPaste,
  receivablesByCustomer,
  saleOutstanding,
  salesByCustomer,
  salesByOrder,
  type SaleLine,
} from "./sales";

const sale = (p: Partial<SaleLine>): SaleLine => ({
  id: "s",
  orderId: "o1",
  customerId: "c1",
  salesDate: "2026-12-01",
  supply: 1_000_000,
  vat: 100_000,
  status: "normal",
  allocated: 0,
  ...p,
});

describe("미수금 (PRD 10.8)", () => {
  it("공급가 + 세액 − 수금 배분액, 취소는 0", () => {
    expect(saleOutstanding(sale({}))).toBe(1_100_000);
    expect(saleOutstanding(sale({ allocated: 600_000 }))).toBe(500_000);
    expect(saleOutstanding(sale({ status: "cancelled" }))).toBe(0);
  });

  it("★ 매출 → 수금 후 미수금이 맞게 줄어든다", () => {
    const before = receivablesByCustomer([sale({ id: "a" }), sale({ id: "b", supply: 2_000_000, vat: 200_000 })], "2026-12-16");
    expect(before[0].balance).toBe(3_300_000);
    const after = receivablesByCustomer([sale({ id: "a", allocated: 1_100_000 }), sale({ id: "b", supply: 2_000_000, vat: 200_000, allocated: 400_000 })], "2026-12-16");
    expect(after[0].balance).toBe(1_800_000);
    expect(after[0].count).toBe(1);
  });

  it("30·60·90일 구간과 가장 오래된 경과일", () => {
    expect(agingBucket(0)).toBe("d30");
    expect(agingBucket(30)).toBe("d30");
    expect(agingBucket(31)).toBe("d60");
    expect(agingBucket(61)).toBe("d90");
    expect(agingBucket(91)).toBe("over90");
    const r = receivablesByCustomer(
      [
        sale({ id: "a", salesDate: "2026-12-10" }),
        sale({ id: "b", salesDate: "2026-10-01" }),
        sale({ id: "c", salesDate: "2026-08-01", customerId: "c2", supply: 10, vat: 1 }),
      ],
      "2026-12-16",
    );
    expect(r[0]).toMatchObject({ customerId: "c1", balance: 2_200_000, oldestDays: 76, buckets: { d30: 1_100_000, d60: 0, d90: 1_100_000, over90: 0 } });
    expect(r[1]).toMatchObject({ customerId: "c2", oldestDays: 137, buckets: { over90: 11 } });
  });
});

describe("월별·고객사별 매출", () => {
  it("최근 n개월 (해 넘김)", () => {
    expect(monthsBack("2026-02-10", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
  it("월별 공급가 합, 취소 제외", () => {
    const m = monthlySales(
      [sale({ salesDate: "2026-11-30" }), sale({ salesDate: "2026-12-01" }), sale({ salesDate: "2026-12-31", status: "cancelled" }), sale({ salesDate: "2025-01-01" })],
      ["2026-11", "2026-12"],
    );
    expect(m).toEqual([
      { month: "2026-11", supply: 1_000_000, count: 1 },
      { month: "2026-12", supply: 1_000_000, count: 1 },
    ]);
  });
  it("고객사별 비중", () => {
    const r = salesByCustomer([sale({ customerId: "a", supply: 300 }), sale({ customerId: "b", supply: 100 }), sale({ customerId: "a", supply: 100, status: "cancelled" })]);
    expect(r).toEqual([
      { customerId: "a", supply: 300, share: 0.75 },
      { customerId: "b", supply: 100, share: 0.25 },
    ]);
  });
});

describe("수주별·수주잔고", () => {
  it("수주별 매출액·미수", () => {
    const m = salesByOrder([sale({ allocated: 100_000 }), sale({ status: "cancelled" }), sale({ orderId: "o2" })]);
    expect(m.get("o1")).toEqual({ supply: 1_000_000, billed: 1_100_000, received: 100_000, outstanding: 1_000_000 });
    expect(m.get("o2")?.outstanding).toBe(1_100_000);
  });
  it("수주잔고 = 진행 중 수주금액 − 매출 공급가", () => {
    expect(orderBacklog({ status: "in_progress", amount: 50_000_000 }, 20_000_000)).toBe(30_000_000);
    expect(orderBacklog({ status: "delivered", amount: 50_000_000 }, 0)).toBe(0);
  });
});

describe("수금 배분", () => {
  it("오래된 매출부터 채우고 남으면 선수금", () => {
    expect(autoAllocate(1_500_000, [{ id: "a", outstanding: 1_100_000 }, { id: "b", outstanding: 2_200_000 }])).toEqual({ a: 1_100_000, b: 400_000 });
    expect(autoAllocate(100, [{ id: "a", outstanding: 50 }])).toEqual({ a: 50 });
    expect(autoAllocate(0, [{ id: "a", outstanding: 50 }])).toEqual({});
  });
  it("미수보다 많이·수금액보다 많이 배분하면 오류", () => {
    const e = allocationErrors(100, [
      { id: "a", amount: 60, outstanding: 50 },
      { id: "b", amount: 50, outstanding: 50 },
    ]);
    expect(e).toEqual({ overSales: ["a"], overPayment: true, sum: 110 });
    expect(allocationErrors(100, [{ id: "a", amount: 50, outstanding: 50 }])).toEqual({ overSales: [], overPayment: false, sum: 50 });
  });
});

describe("엑셀 붙여넣기", () => {
  it("날짜·금액 읽기", () => {
    expect(parseLooseDate("2026.12.1")).toBe("2026-12-01");
    expect(parseLooseDate("2026/12/31")).toBe("2026-12-31");
    expect(parseLooseDate("20261201")).toBe("2026-12-01");
    expect(parseLooseDate("2026-02-30")).toBeNull();
    expect(parseLooseAmount("12,500,000원")).toBe(12_500_000);
    expect(parseLooseAmount("")).toBe(0);
    expect(parseLooseAmount("12.5")).toBeNull();
  });
  it("제목 줄을 건너뛰고 빠진 칸을 표시", () => {
    const text = "고객사\t수주일\t차종\t품번\t품명\t납기\t금액\n현대자동차\t2026-12-01\tNE1\t65111-AA\tFRT DOOR\t2027-03-31\t50,000,000\n\t\t\t\t\t2027-13-01\tabc\n";
    const r = parseOrderPaste(text, "2026-12-16");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ line: 2, customer: "현대자동차", order_date: "2026-12-01", part_no: "65111-AA", due_date: "2027-03-31", amount: 50_000_000, errors: [] });
    expect(r[1].errors).toEqual(["customer", "part_name", "due_date", "amount"]);
    expect(r[1].order_date).toBe("2026-12-16");
  });
});
