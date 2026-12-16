import type { PoListFilters } from "@/lib/data/procurement";

type SP = Record<string, string | string[] | undefined>;

/** 주소의 ?tab=outsourcing&all=1&q=… 를 발주 목록 조건으로 (기본: 자재·표준품, 입고 안 끝난 것만) */
export function readPoFilters(sp: SP): PoListFilters {
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : undefined;
  return { tab: sp.tab === "outsourcing" ? "outsourcing" : "material", open: sp.all !== "1", q };
}
