import { REPORT_PERIODS, type ReportPeriodKind } from "@mes/core";

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);

export interface ReportFilters {
  kind: ReportPeriodKind;
  from?: string;
  to?: string;
}

/** 주소의 ?period=month|last_month|quarter|year|custom&from=&to= */
export function readReportFilters(sp: SP): ReportFilters {
  const k = str(sp.period);
  const from = dateOk(str(sp.from));
  const to = dateOk(str(sp.to));
  const kind = REPORT_PERIODS.includes(k as ReportPeriodKind) ? (k as ReportPeriodKind) : from && to ? "custom" : "month";
  return kind === "custom" ? { kind, from, to } : { kind };
}

export function reportQuery(f: ReportFilters): string {
  const p = new URLSearchParams({ period: f.kind });
  if (f.kind === "custom") {
    if (f.from) p.set("from", f.from);
    if (f.to) p.set("to", f.to);
  }
  return `?${p.toString()}`;
}
