import { describe, expect, it } from "vitest";
import { latestStatePerCode, parseIngestBody, statusOfEvent } from "./ingest";

const now = Date.parse("2026-12-20T01:00:00Z");

describe("수신 API 본문 검사", () => {
  it("객체 하나, 시각 없으면 지금", () => {
    const r = parseIngestBody({ equipment_code: "MCT-02", event: "run", program: "O1234" }, now);
    expect(r).toEqual({ ok: true, events: [{ code: "MCT-02", event: "RUN", program: "O1234", value: null, occurredAt: now }] });
  });
  it("배열·시간대 있는 시각·숫자 value", () => {
    const r = parseIngestBody(
      [
        { equipment_code: "MCT-02", event: "COUNT", value: 5, occurred_at: "2026-12-20T09:59:00+09:00" },
        { equipment_code: "MCT-02", event: "ALARM", value: "E101" },
      ],
      now,
    );
    expect(r.ok && r.events.map((e) => [e.event, e.value, e.occurredAt])).toEqual([
      ["COUNT", "5", now - 60_000],
      ["ALARM", "E101", now],
    ]);
  });
  it("형식 오류는 400, 내용 오류는 422 (몇 번째인지 함께)", () => {
    expect(parseIngestBody("x", now)).toMatchObject({ ok: false, status: 400 });
    expect(parseIngestBody([], now)).toMatchObject({ ok: false, status: 400 });
    expect(parseIngestBody(Array.from({ length: 101 }, () => ({ equipment_code: "A", event: "RUN" })), now)).toMatchObject({ ok: false, status: 400 });
    expect(parseIngestBody([{ equipment_code: "A", event: "RUN" }, { event: "RUN" }], now)).toMatchObject({ ok: false, status: 422, index: 1 });
    expect(parseIngestBody({ equipment_code: "A", event: "START" }, now)).toMatchObject({ ok: false, status: 422 });
    expect(parseIngestBody({ equipment_code: "A", event: "RUN", occurred_at: "2026-12-20 10:00" }, now)).toMatchObject({ ok: false, status: 422 });
    expect(parseIngestBody({ equipment_code: "A", event: "RUN", occurred_at: "2026-12-20T02:00:00Z" }, now)).toMatchObject({ ok: false, status: 422 });
    expect(parseIngestBody({ equipment_code: "A", event: "RUN", occurred_at: "2026-12-01T00:00:00Z" }, now)).toMatchObject({ ok: false, status: 422 });
    expect(parseIngestBody({ equipment_code: "A", event: "COUNT", value: "많이" }, now)).toMatchObject({ ok: false, status: 422 });
    expect(parseIngestBody({ equipment_code: "A", event: "RUN", program: { x: 1 } }, now)).toMatchObject({ ok: false, status: 422 });
  });
});

describe("설비별 마지막 상태", () => {
  it("COUNT 는 빼고 가장 늦은 신호", () => {
    const r = parseIngestBody(
      [
        { equipment_code: "A", event: "STOP", occurred_at: "2026-12-20T00:59:00Z" },
        { equipment_code: "A", event: "RUN", occurred_at: "2026-12-20T00:58:00Z" },
        { equipment_code: "A", event: "COUNT", value: 1 },
        { equipment_code: "B", event: "IDLE" },
      ],
      now,
    );
    if (!r.ok) throw new Error("parse");
    const m = latestStatePerCode(r.events);
    expect(m.get("A")?.event).toBe("STOP");
    expect(m.get("B")?.event).toBe("IDLE");
    expect(statusOfEvent("ALARM")).toBe("stopped");
    expect(statusOfEvent("RUN")).toBe("running");
  });
});
