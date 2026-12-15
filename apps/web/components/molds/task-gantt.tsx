import { addDays, daysBetween, toKstDate } from "@mes/core";
import { cx } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { TaskStatus } from "@/lib/types";

export interface GanttRow {
  key: string;
  label: string;
  start: string;
  end: string;
  actualStart: string | null;
  actualEnd: string | null;
  status: TaskStatus;
}

/** 미니 간트: 계획 막대(회색·상태색) 위에 실적 막대(파랑), 오늘 세로선, 납기 표시 */
export function TaskGantt({ rows, today, due }: { rows: GanttRow[]; today: string; due: string | null }) {
  const dated = rows.filter((r) => r.start && r.end);
  const dates = dated.flatMap((r) => [r.start, r.end, r.actualStart ? toKstDate(r.actualStart) : r.start]);
  if (due) dates.push(due);
  let min = dates.reduce((a, b) => (b < a ? b : a));
  let max = dates.reduce((a, b) => (b > a ? b : a));
  // 오늘이 일정 가까이(2주 이내)에 있을 때만 범위에 넣는다. 멀리 있으면 막대가 너무 작아진다
  if (today < min && daysBetween(today, min) <= 14) min = today;
  if (today > max && daysBetween(max, today) <= 14) max = today;
  const showToday = today >= min && today <= max;
  const span = Math.max(1, daysBetween(min, max) + 1);
  const pos = (d: string) => (daysBetween(min, d) / span) * 100;
  const width = (s: string, e: string) => ((daysBetween(s, e) + 1) / span) * 100;

  // 눈금: 주 단위(월요일) 또는 너무 길면 월 단위
  const ticks: string[] = [];
  const step = span > 120 ? 30 : span > 35 ? 7 : span > 14 ? 2 : 1;
  for (let d = min, i = 0; d <= max && i < 400; d = addDays(d, step), i++) ticks.push(d);

  const color = (r: GanttRow) =>
    r.status === "done"
      ? "bg-ok/70"
      : r.end < today && r.status !== "cancelled"
        ? "bg-bad/70"
        : r.status === "in_progress" || r.status === "paused"
          ? "bg-brand-500/60"
          : "bg-slate-300";

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3" aria-label={t("molds.tasks.gantt")}>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">{t("molds.tasks.gantt")}</span>
        <Legend className="bg-slate-300" label={t("enums.taskStatus.waiting")} />
        <Legend className="bg-brand-500/60" label={t("enums.taskStatus.in_progress")} />
        <Legend className="bg-ok/70" label={t("enums.taskStatus.done")} />
        <Legend className="bg-bad/70" label={t("molds.tasks.late")} />
        <Legend className="h-1.5 bg-brand-700" label={t("molds.tasks.actual")} />
        {showToday && <span className="inline-flex items-center gap-1"><span className="inline-block h-3 border-l-2 border-brand-600" />{t("molds.tasks.today")}</span>}
        {due && <span className="inline-flex items-center gap-1"><span className="inline-block h-3 border-l-2 border-dashed border-bad" />{t("molds.dueDate")} {due.slice(5).replace("-", "/")}</span>}
      </div>
      <div className="grid grid-cols-[120px_1fr] gap-x-2 text-sm">
        <div />
        <div className="relative h-5 border-b border-slate-200 text-[11px] text-slate-500">
          {ticks.map((d) => (
            <span key={d} className="absolute -translate-x-1/2 num" style={{ left: `${pos(d) + 50 / span}%` }}>
              {d.slice(5).replace("-", "/")}
            </span>
          ))}
        </div>
        {dated.map((r) => {
          const as = r.actualStart ? toKstDate(r.actualStart) : null;
          const ae = r.actualEnd ? toKstDate(r.actualEnd) : as ? today : null;
          return (
            <div key={r.key} className="contents">
              <div className="truncate py-1.5 pr-1 text-slate-700" title={r.label}>
                {r.label}
              </div>
              <div className="relative h-8 border-b border-slate-50">
                {showToday && <div className="absolute inset-y-0 border-l-2 border-brand-600" style={{ left: `${pos(today) + 50 / span}%` }} />}
                {due && <div className="absolute inset-y-0 border-l-2 border-dashed border-bad" style={{ left: `${pos(due) + 50 / span}%` }} />}
                <div
                  className={cx("absolute top-1.5 h-4 rounded", color(r))}
                  style={{ left: `${pos(r.start)}%`, width: `${width(r.start, r.end)}%` }}
                  title={`${r.start} ~ ${r.end}`}
                />
                {as && ae && (
                  <div
                    className="absolute top-5 h-1.5 rounded bg-brand-700"
                    style={{ left: `${pos(as)}%`, width: `${width(as, ae < as ? as : ae)}%` }}
                    title={`${as} ~ ${ae}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cx("inline-block h-3 w-5 rounded", className)} />
      {label}
    </span>
  );
}
