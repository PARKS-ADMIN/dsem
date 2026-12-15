import type { Metadata } from "next";
import { PrintToolbar } from "@/components/print-toolbar";
import { requireMember } from "@/lib/auth";
import { getPlanData } from "@/lib/data/schedule";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("dispatch.print") };
export const instant = false;

const OPEN = ["waiting", "in_progress", "paused"];

/** 작업지시서 인쇄 (A4, 작업자별 1장: 금형번호·부품·공정·설비·계획시간·특기사항) */
export default async function DispatchPrintPage({ searchParams }: PageProps<"/dispatch/print">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : kstToday();
  const data = await getPlanData(ctx.company.id);
  const moldNo = new Map(data.molds.map((m) => [m.id, m.moldNo]));
  const equipName = new Map(data.equipment.map((e) => [e.id, e.name]));
  const pages = data.workers
    .map((w) => ({
      worker: w,
      tasks: data.tasks.filter((x) => x.assigneeId === w.id && OPEN.includes(x.status) && (!x.dispatchDate || x.dispatchDate <= date)),
    }))
    .filter((p) => p.tasks.length > 0);

  return (
    <>
      <PrintToolbar title={`${t("dispatch.print")} — ${date}`} />
      {pages.length === 0 && <p className="p-10 text-center text-slate-500">{t("dispatch.printEmpty")}</p>}
      {pages.map(({ worker, tasks }) => {
        const total = Math.round(tasks.reduce((s, x) => s + (x.minutes ?? 0), 0) / 6) / 10;
        return (
          <section key={worker.id} className="a4-page" data-testid="print-page">
            <header className="mb-4 flex items-end justify-between border-b-2 border-slate-800 pb-2">
              <div>
                <div className="text-sm">{ctx.company.name}</div>
                <h2 className="text-2xl font-extrabold">{t("dispatch.sheetTitle")}</h2>
              </div>
              <div className="text-right">
                <div>
                  {t("dispatch.date")}: <b>{date}</b>
                </div>
                <div className="text-lg">
                  {t("dispatch.worker")}: <b>{worker.name}</b>
                </div>
              </div>
            </header>
            <table className="print-table">
              <thead>
                <tr>
                  <th className="w-8">#</th>
                  <th>{t("molds.moldNo")}</th>
                  <th>{t("molds.tasks.part")}</th>
                  <th>{t("templates.process")}</th>
                  <th>{t("molds.tasks.equipment")}</th>
                  <th className="w-20">{t("molds.tasks.plannedH")}</th>
                  <th>{t("dispatch.remark")}</th>
                  <th className="w-16">{t("dispatch.check")}</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((x, i) => (
                  <tr key={x.id}>
                    <td className="text-center">{i + 1}</td>
                    <td className="font-semibold">{moldNo.get(x.moldId)}</td>
                    <td>{x.partName}</td>
                    <td>{x.processName}</td>
                    <td>{x.equipmentId ? equipName.get(x.equipmentId) : ""}</td>
                    <td className="text-right">{x.minutes ? Math.round((x.minutes / 60) * 10) / 10 : ""}</td>
                    <td>{x.note}</td>
                    <td />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="text-right font-semibold">
                    {t("common.total")}
                  </td>
                  <td className="text-right font-semibold">{total}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
            <SignBoxes labels={[t("print.signWorker"), t("print.signLead"), t("print.signManager")]} />
          </section>
        );
      })}
    </>
  );
}

function SignBoxes({ labels }: { labels: string[] }) {
  return (
    <div className="mt-6 ml-auto grid w-72 grid-cols-3 border border-slate-800 text-center text-sm">
      {labels.map((l) => (
        <div key={l} className="border-l border-slate-800 first:border-l-0">
          <div className="border-b border-slate-800 py-1">{l}</div>
          <div className="h-14" />
        </div>
      ))}
    </div>
  );
}
