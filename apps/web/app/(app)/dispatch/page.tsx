import { addDays, addWorkdays } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Printer } from "lucide-react";
import { DispatchBoard } from "@/components/dispatch/dispatch-board";
import { Input, PageHeader, buttonClass } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getPlanData } from "@/lib/data/schedule";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.dispatch") };
export const instant = false;

const OPEN = ["waiting", "in_progress", "paused"];

/** S34 작업지시 (오늘의 작업) */
export default async function DispatchPage({ searchParams }: PageProps<"/dispatch">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const today = kstToday();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const cal = calendarOf(ctx.company);
  const horizon = addWorkdays(date, 3, cal);

  const data = await getPlanData(ctx.company.id);
  const moldNo = new Map(data.molds.map((m) => [m.id, m.moldNo]));
  const equipName = new Map(data.equipment.map((e) => [e.id, e.name]));
  const card = (x: (typeof data.tasks)[number]) => ({
    id: x.id,
    moldNo: moldNo.get(x.moldId) ?? "",
    processName: x.processName,
    partName: x.partName,
    equipmentName: x.equipmentId ? (equipName.get(x.equipmentId) ?? null) : null,
    minutes: x.minutes,
    start: x.start,
    end: x.end,
    status: x.status,
    assigneeId: x.assigneeId,
    dispatchDate: x.dispatchDate,
    note: x.note,
  });
  const open = data.tasks.filter((x) => OPEN.includes(x.status) && !x.isOutsourced);
  const unassigned = open
    .filter((x) => !x.assigneeId && x.start && x.start <= horizon)
    .sort((a, b) => (a.start! < b.start! ? -1 : a.start! > b.start! ? 1 : 0))
    .map(card);
  const assigned = open.filter((x) => x.assigneeId && (!x.dispatchDate || x.dispatchDate <= date)).map(card);

  return (
    <>
      <PageHeader
        title={t("nav.dispatch")}
        description={t("dispatch.description")}
        actions={
          <Link href={`/dispatch/print?date=${date}`} className={buttonClass("secondary")} target="_blank">
            <Printer className="h-4 w-4" /> {t("dispatch.print")}
          </Link>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-600">{t("dispatch.date")}</span>
          <Input type="date" name="date" defaultValue={date} className="w-44" />
        </label>
        <button type="submit" className={buttonClass("secondary")}>
          {t("common.view")}
        </button>
        <Link href={`/dispatch?date=${addDays(date, -1)}`} className={buttonClass("ghost")}>
          {t("dispatch.prevDay")}
        </Link>
        <Link href="/dispatch" className={buttonClass("ghost")}>
          {t("dispatch.today")}
        </Link>
        <Link href={`/dispatch?date=${addDays(date, 1)}`} className={buttonClass("ghost")}>
          {t("dispatch.nextDay")}
        </Link>
      </form>
      <DispatchBoard key={date} date={date} unassigned={unassigned} assigned={assigned} workers={data.workers} />
    </>
  );
}
