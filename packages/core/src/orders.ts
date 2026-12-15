/**
 * 수주·금형·파트리스트 계산 (PRD 7.3 S21, 7.4 S31, 10.8)
 */

/** 부가세 10%. 원 단위 미만은 버린다(세금계산서 관행) */
export function vatOf(supply: number): number {
  if (!Number.isFinite(supply) || supply <= 0) return 0;
  return Math.floor(supply / 10);
}

/** 금형별 금액 합 − 수주금액. 0 이 아니면 S21 노란 경고 */
export function allocationDiff(orderAmount: number, moldAmounts: number[]): number {
  const sum = moldAmounts.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
  return sum - (Number.isFinite(orderAmount) ? orderAmount : 0);
}

/** "1,234,000" 같은 글자를 숫자로. 못 읽으면 null */
export function parseAmount(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === "number") return Number.isFinite(text) ? text : null;
  const cleaned = text.replace(/[,\s원₩]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * 엑셀에서 복사한 글자(탭·줄바꿈 구분)를 표로 나눈다.
 * 칸 안에 줄바꿈이 있으면 엑셀은 "…" 로 감싸서 복사하므로 그것도 처리한다.
 */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

export type PartSource = "make" | "buy" | "outsource";

export interface PastedPart {
  part_no: string;
  name: string;
  material: string;
  spec: string;
  qty: number;
  source: PartSource;
}

/** 구분 글자 → 코드. 모르는 값은 내작 */
export function partSourceFrom(text: string): PartSource {
  const v = text.trim().toLowerCase();
  if (/^(구매|표준품|buy|purchase|구입)/.test(v)) return "buy";
  if (/^(외주|outsource|outsourc)/.test(v)) return "outsource";
  return "make";
}

const HEADER_WORDS = /부품번호|부품명|품명|재질|규격|수량|part|name/i;

/**
 * 파트리스트 붙여넣기 (PRD S31 파트리스트 탭 [엑셀에서 붙여넣기]).
 * 열 순서: 부품번호, 부품명, 재질, 규격, 수량, 구분. 첫 줄이 제목이면 건너뛴다.
 * 열이 1개뿐이면 부품명으로 본다.
 */
export function parsePartRows(text: string): PastedPart[] {
  const rows = parseTsv(text);
  if (rows.length > 0 && rows[0].some((c) => HEADER_WORDS.test(c)) && !rows[0].some((c) => /^\d+(\.\d+)?$/.test(c))) {
    rows.shift();
  }
  return rows
    .map((r) => {
      if (r.length === 1) return { part_no: "", name: r[0], material: "", spec: "", qty: 1, source: "make" as PartSource };
      const qty = parseAmount(r[4] ?? "");
      return {
        part_no: r[0] ?? "",
        name: r[1] ?? "",
        material: r[2] ?? "",
        spec: r[3] ?? "",
        qty: qty !== null && qty >= 0 ? qty : 1,
        source: partSourceFrom(r[5] ?? ""),
      };
    })
    .filter((p) => p.name !== "");
}

/** 오늘(KST 날짜 "YYYY-MM-DD")에서 납기까지 남은 날. 지났으면 음수 */
export function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.UTC(+fromDate.slice(0, 4), +fromDate.slice(5, 7) - 1, +fromDate.slice(8, 10));
  const b = Date.UTC(+toDate.slice(0, 4), +toDate.slice(5, 7) - 1, +toDate.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** 납기 표시 "D-3", "D-day", "D+2" */
export function dDayLabel(today: string, due: string): string {
  const d = daysBetween(today, due);
  if (d === 0) return "D-day";
  return d > 0 ? `D-${d}` : `D+${-d}`;
}
