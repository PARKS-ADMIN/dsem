import { addDays, isoWeekday } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ScheduleBoard } from "@/components/schedule/schedule-board";
import { Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { canEdit, requireMember } from "@/lib/auth";
import { calendarOf } from "@/lib/calendar";
import { getPlanData } from "@/lib/data/schedule";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { refreshStaleMetrics } from "@/lib/metrics";

export const metadata: Metadata = { title: t("nav.schedule") };
export const instant = false;

const RANGES = { week: 7, "2w": 14, month: 28 } as const;
type Range = keyof typeof RANGES | "custom";
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** S32 공정계획: 금형별 간트 / 설비별 간트 / 설비 부하표 */
export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const sp = await searchParams;
  const today = kstToday();
  await refreshStaleMetrics(ctx.company.id);

  const range: Range = sp.range === "week" || sp.range === "2w" || sp.range === "month" || sp.range === "custom" ? sp.range : "2w";
  const monday = addDays(today, 1 - isoWeekday(today));
  const from = isDay(sp.from) ? sp.from : monday;
  let to = range === "custom" && isDay(sp.to) && sp.to >= from ? sp.to : addDays(from, (RANGES[range as keyof typeof RANGES] ?? 14) - 1);
  if (addDays(from, 92) < to) to = addDays(from, 92);
  const span = range === "custom" ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : RANGES[range];

  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const filters = { q: str("q"), equipment: str("equipment"), worker: str("worker"), process: str("process") };
  const view = sp.view === "equipment" || sp.view === "load" ? sp.view : "mold";

  const data = await getPlanData(ctx.company.id);
  const q = filters.q.toLowerCase();
  const molds = q ? data.molds.filter((m) => m.moldNo.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)) : data.molds;
  const moldIds = new Set(molds.map((m) => m.id));
  const tasks = data.tasks.filter(
    (x) =>
      moldIds.has(x.moldId) &&
      (!filters.equipment || x.equipmentId === filters.equipment) &&
      (!filters.worker || x.assigneeId === filters.worker) &&
      (!filters.process || x.processId === filters.process),
  );

  const link = (f: string, t2?: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "from" && k !== "to") p.set(k, v);
    p.set("from", f);
    if (t2) p.set("to", t2);
    return `/schedule?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title={t("nav.schedule")} description={t("schedule.description")} />
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <input type="hidden" name="view" value={view} />
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-600">{t("schedule.range")}</span>
          <Select name="range" defaultValue={range} className="w-32">
            <option value="week">{t("schedule.ranges.week")}</option>
            <option value="2w">{t("schedule.ranges.2w")}</option>
            <option value="month">{t("schedule.ranges.month")}</option>
            <option value="custom">{t("schedule.ranges.custom")}</option>
          </Select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-600">{t("schedule.from")}</span>
          <Input type="date" name="from" defaultValue={from} className="w-40" />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-600">{t("schedule.to")}</span>
          <Input type="date" name="to" defaultValue={to} className="w-40" />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-slate-600">{t("schedule.mold")}</span>
          <Input name="q" defaultValue={filters.q} placeholder={t("schedule.moldPlaceholder")} className="w-40" />
        </label>
        <FilterSelect name="equipment" label={t("molds.tasks.equipment")} value={filters.equipment} options={data.equipment} />
        <FilterSelect name="process" label={t("templates.process")} value={filters.process} options={data.processes} />
        <FilterSelect name="worker" label={t("molds.tasks.assignee")} value={filters.worker} options={data.workers} />
        <button type="submit" className={buttonClass("secondary")}>
          {t("common.filter")}
        </button>
        <div className="ml-auto flex gap-1">
          <Link href={link(addDays(from, -span), range === "custom" ? addDays(to, -span) : undefined)} className={buttonClass("ghost")} aria-label={t("schedule.prev")}>
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <Link href={link(monday, range === "custom" ? addDays(monday, span - 1) : undefined)} className={buttonClass("ghost")}>
            {t("schedule.thisWeek")}
          </Link>
          <Link href={link(addDays(from, span), range === "custom" ? addDays(to, span) : undefined)} className={buttonClass("ghost")} aria-label={t("schedule.next")}>
            <ChevronRight className="h-5 w-5" />
          </Link>
        </div>
      </form>
      <ScheduleBoard
        key={`${from}-${to}`}
        molds={molds}
        tasks={tasks}
        allTasks={data.tasks}
        equipment={data.equipment}
        workers={data.workers}
        from={from}
        to={to}
        today={today}
        calendar={calendarOf(ctx.company)}
        editable={canEdit(ctx.role)}
        initialView={view}
      />
    </>
  );
}

function FilterSelect({ name, label, value, options }: { name: string; label: string; value: string; options: { id: string; name: string }[] }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-600">{label}</span>
      <Select name={name} defaultValue={value} className="w-36">
        <option value="">{t("common.all")}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
    </label>
  );
}
