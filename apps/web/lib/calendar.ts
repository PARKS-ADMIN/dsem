import type { WorkCalendar } from "@mes/core";

/** 회사 설정(시각 "08:30:00")을 계산용 달력으로 */
export function calendarOf(c: { work_start: string; work_end: string; lunch_start: string; lunch_end: string; work_days: number[] }): WorkCalendar {
  return {
    workStart: c.work_start.slice(0, 5),
    workEnd: c.work_end.slice(0, 5),
    lunchStart: c.lunch_start.slice(0, 5),
    lunchEnd: c.lunch_end.slice(0, 5),
    workDays: c.work_days?.length ? c.work_days : [1, 2, 3, 4, 5],
  };
}
