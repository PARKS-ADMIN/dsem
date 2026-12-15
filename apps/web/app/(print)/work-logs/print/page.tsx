import type { Metadata } from "next";
import { PrintToolbar } from "@/components/print-toolbar";
import { requireMember } from "@/lib/auth";
import { getWorkLogs, type WorkLogRow } from "@/lib/data/worklogs";
import { hoursText, kstToday, kstTime } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("workLogs.print") };
export const instant = false;

/** S44 작업일보 인쇄 (A4 세로, 작업자별 1장) */
export default async function WorkLogPrintPage({ searchParams }: PageProps<"/work-logs/print">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const sp = await searchParams;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : kstToday();
  const worker = typeof sp.worker === "string" && /^[0-9a-f-]{36}$/.test(sp.worker) ? sp.worker : undefined;
  const rows = await getWorkLogs(ctx.company.id, { from: date, to: date, workerId: worker }, ctx.company.work_end.slice(0, 5));
  const byWorker = new Map<string, WorkLogRow[]>();
  for (const r of rows.sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) byWorker.set(r.workerId, [...(byWorker.get(r.workerId) ?? []), r]);
  const pages = [...byWorker.values()].sort((a, b) => a[0].workerName.localeCompare(b[0].workerName, "ko"));

  return (
    <>
      <PrintToolbar title={`${t("workLogs.print")} — ${date}`} />
      {pages.length === 0 && <p className="p-10 text-center text-slate-500">{t("workLogs.empty")}</p>}
      {pages.map((list) => {
        const total = list.reduce((s, r) => s + (r.workMinutes ?? 0), 0);
        const remarks = list.filter((r) => r.result === "defect" || r.anomalies.length > 0 || r.note);
        return (
          <section key={list[0].workerId} className="a4-page" data-testid="print-page">
            <header className="mb-4 flex items-end justify-between border-b-2 border-slate-800 pb-2">
              <div>
                <div className="text-sm">{ctx.company.name}</div>
                <h2 className="text-2xl font-extrabold">{t("workLogs.sheetTitle")}</h2>
              </div>
              <div className="text-right">
                <div>
                  {t("workLogs.date")}: <b>{date}</b>
                </div>
                <div className="text-lg">
                  {t("dispatch.worker")}: <b>{list[0].workerName}</b>
                </div>
              </div>
            </header>
            <table className="print-table">
              <thead>
                <tr>
                  <th>{t("molds.moldNo")}</th>
                  <th>{t("molds.tasks.part")}</th>
                  <th>{t("templates.process")}</th>
                  <th>{t("molds.tasks.equipment")}</th>
                  <th>{t("shop.finish.startAt")}</th>
                  <th>{t("shop.finish.endAt")}</th>
                  <th>{t("workLogs.hours")}</th>
                  <th>{t("shop.finish.result")}</th>
                  <th>{t("shop.finish.memo")}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.moldNo}</td>
                    <td>{r.partName}</td>
                    <td>{r.processName}</td>
                    <td>{r.equipmentName}</td>
                    <td>{kstTime(r.startedAt, date)}</td>
                    <td>{r.endedAt ? kstTime(r.endedAt, date) : t("workLogs.running")}</td>
                    <td className="text-right">{r.workMinutes === null ? "" : hoursText(r.workMinutes)}</td>
                    <td>
                      {r.result ? t(`shop.finish.results.${r.result}`) : ""}
                      {r.defectName ? ` (${r.defectName})` : ""}
                    </td>
                    <td>{r.note}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={6} className="text-right font-semibold">
                    {t("workLogs.totalHours")}
                  </td>
                  <td className="text-right font-semibold">{hoursText(total)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
            <div className="mt-4">
              <div className="mb-1 text-sm font-bold">{t("workLogs.remarks")}</div>
              <div className="min-h-20 border border-slate-800 p-2 text-sm">
                {remarks.map((r) => (
                  <div key={r.id}>
                    {r.moldNo} {r.processName}: {[r.defectName, r.anomalies.map((a) => t(`workLogs.anomaly.${a}`)).join(", "), r.editReason].filter(Boolean).join(" · ")}
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-6 ml-auto grid w-72 grid-cols-3 border border-slate-800 text-center text-sm">
              {[t("print.signWorker"), t("print.signLead"), t("print.signManager")].map((l) => (
                <div key={l} className="border-l border-slate-800 first:border-l-0">
                  <div className="border-b border-slate-800 py-1">{l}</div>
                  <div className="h-14" />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
