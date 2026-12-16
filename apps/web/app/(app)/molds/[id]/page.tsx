import { dDayLabel, daysBetween } from "@mes/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { CloneForm } from "@/components/molds/clone-form";
import { DocumentsPanel } from "@/components/molds/documents-panel";
import { MoldOverviewForm } from "@/components/molds/overview-form";
import { PartsEditor } from "@/components/molds/parts-editor";
import { MoldQuickControls } from "@/components/molds/quick-controls";
import { DueBadge, MoldStatusBadge, ProgressBar, SignalDot } from "@/components/status";
import { Alert, Card, PageHeader, buttonClass, cx } from "@/components/ui";
import { cancelMold } from "@/lib/actions/molds";
import { canEdit, requireMember } from "@/lib/auth";
import { getDocuments, getMemberOptions, getMold, getMoldCounts, getParts } from "@/lib/data/molds";
import { getOrderOptions } from "@/lib/data/orders";
import { getEquipmentOptions, getTasks, getWorkerOptions } from "@/lib/data/tasks";
import { getProcessOptions, getTemplatesFull } from "@/lib/data/templates";
import { calendarOf } from "@/lib/calendar";
import { refreshStaleMetrics } from "@/lib/metrics";
import { TasksEditor } from "@/components/molds/tasks-editor";
import { WorkLogTable } from "@/components/worklogs/work-log-table";
import { getLogRefs } from "@/lib/data/refs";
import { listPurchaseOrders } from "@/lib/data/procurement";
import { PoTable } from "@/components/procurement/po-table";
import { AuditLink } from "@/components/audit-link";
import { ChangeTable } from "@/components/changes/change-table";
import { listChanges } from "@/lib/data/changes";
import { getCostDetail } from "@/lib/data/costs";
import { CompositionBar, CostSummary } from "@/components/costs/cost-parts";
import { getWorkLogs } from "@/lib/data/worklogs";
import { MAX_UPLOAD_BYTES } from "@/lib/env";
import { kstToday, shortDate } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("molds.title") };
export const instant = false;

type Tab = "overview" | "parts" | "process" | "work" | "procurement" | "changes" | "cost" | "docs";
/** 아직 안 만든 탭은 열리는 단계를 보여 준다 */
const TABS: { key: Tab; milestone?: string; office?: boolean }[] = [
  { key: "overview" },
  { key: "parts" },
  { key: "process" },
  { key: "work" },
  { key: "procurement", office: true },
  { key: "changes", office: true },
  { key: "cost", office: true },
  { key: "docs" },
];

/** S31 금형 상세 */
export default async function MoldDetailPage({ params, searchParams }: PageProps<"/molds/[id]">) {
  const ctx = await requireMember();
  const { id } = await params;
  const sp = await searchParams;
  await refreshStaleMetrics(ctx.company.id);
  const mold = await getMold(ctx.company.id, id, ctx.role);
  if (!mold) notFound();
  const office = ctx.role !== "worker";
  const edit = canEdit(ctx.role) && mold.status !== "cancelled";
  const isAdmin = ctx.role === "admin";
  const tabs = TABS.filter((x) => office || !x.office);
  const tab: Tab = tabs.some((x) => x.key === sp.tab && !x.milestone) ? (sp.tab as Tab) : "overview";
  const today = kstToday();
  const open = !["done", "delivered", "cancelled"].includes(mold.status);

  const [counts, members, parts, docs, orders, tasks, processes, equipment, templates, workers, logs, logRefs, pos, changes, costDetail] = await Promise.all([
    getMoldCounts(mold.id),
    edit ? getMemberOptions(ctx.company.id) : Promise.resolve([]),
    tab === "parts" || tab === "process" ? getParts(mold.id) : Promise.resolve([]),
    tab === "docs" ? getDocuments(mold.id) : Promise.resolve([]),
    canEdit(ctx.role) ? getOrderOptions(ctx.company.id) : Promise.resolve([]),
    tab === "process" || tab === "overview" ? getTasks(mold.id) : Promise.resolve([]),
    tab === "process" ? getProcessOptions(ctx.company.id) : Promise.resolve([]),
    tab === "process" ? getEquipmentOptions(ctx.company.id) : Promise.resolve([]),
    tab === "process" && edit ? getTemplatesFull(ctx.company.id) : Promise.resolve([]),
    tab === "process" ? getWorkerOptions(ctx.company.id) : Promise.resolve([]),
    tab === "work" ? getWorkLogs(ctx.company.id, { moldId: mold.id }, ctx.company.work_end.slice(0, 5)) : Promise.resolve([]),
    tab === "work" ? getLogRefs(ctx.company.id) : Promise.resolve(null),
    tab === "procurement" && office ? listPurchaseOrders(ctx.company.id, { tab: "material", open: false, moldId: mold.id }) : Promise.resolve([]),
    tab === "changes" && office ? listChanges(ctx.company.id, { moldId: mold.id }) : Promise.resolve([]),
    tab === "cost" && office ? getCostDetail(ctx.company.id, mold.id, kstToday()) : Promise.resolve(null),
  ]);
  const cloneOrders = orders.some((o) => o.id === mold.order_id) || !mold.order
    ? orders
    : [{ id: mold.order_id, label: mold.order.order_no }, ...orders];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/molds" className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
        {office && mold.order && (
          <>
            {" · "}
            <Link href={`/orders/${mold.order.id}`} className="text-brand-700 hover:underline">
              {t("molds.order")} {mold.order.order_no}
            </Link>
          </>
        )}
      </p>
      <PageHeader
        title={`${mold.mold_no} · ${mold.name}`}
        description={[mold.order?.customer, mold.order?.project_name, mold.orderInfo?.part_no, mold.op_no, t(`enums.dieType.${mold.die_type}`)]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {office && <AuditLink table="molds" row={mold.id} />}
            {canEdit(ctx.role) && <CloneForm moldId={mold.id} orderId={mold.order_id} orders={cloneOrders} />}
          </>
        }
      />

      {sp.cloned && (
        <div className="mb-4">
          <Alert tone="ok">
            {t("molds.clonedDone", { no: mold.clonedFromNo ?? "" })}
          </Alert>
        </div>
      )}
      {mold.status === "cancelled" && (
        <div className="mb-4">
          <Alert tone="warn">{t("molds.cancelled")}</Alert>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Box label={t("molds.status")}>
          <MoldStatusBadge status={mold.status} />
        </Box>
        <Box label={t("molds.dueDate")}>
          <span className="num">{shortDate(mold.due_date)}</span>{" "}
          {open && mold.due_date && <DueBadge days={daysBetween(today, mold.due_date)} label={dDayLabel(today, mold.due_date)} />}
        </Box>
        <Box label={t("molds.expected")}>
          <span className="num">{shortDate(mold.expected_finish)}</span> <SignalDot signal={mold.signal} />
        </Box>
        <Box label={t("molds.progress")}>
          <ProgressBar value={mold.progress_pct} />
        </Box>
        <Box label={t("molds.manager")}>{mold.managerName ?? "–"}</Box>
      </div>

      {edit && (
        <Card className="mb-4">
          <MoldQuickControls
            moldId={mold.id}
            status={mold.status}
            managerId={mold.manager_user_id}
            members={members}
            canCancel={isAdmin}
          />
          <p className="mt-2 text-xs text-slate-500">{t("molds.progressNote")}</p>
        </Card>
      )}

      <nav role="tablist" aria-label={t("molds.title")} className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((x) => {
          const label = t(`molds.tabs.${x.key}`);
          const badge = x.key === "parts" ? counts.parts : x.key === "docs" ? counts.docs : null;
          if (x.milestone)
            return (
              <span
                key={x.key}
                role="tab"
                aria-disabled="true"
                title={t("molds.tabSoon", { m: x.milestone })}
                className="inline-flex min-h-11 cursor-not-allowed items-center gap-1 px-3 text-[15px] text-slate-400"
              >
                {label} <span className="text-xs">({x.milestone})</span>
              </span>
            );
          return (
            <Link
              key={x.key}
              role="tab"
              aria-selected={tab === x.key}
              href={x.key === "overview" ? `/molds/${mold.id}` : `/molds/${mold.id}?tab=${x.key}`}
              className={cx(
                "-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-2 px-3 text-[15px] font-semibold",
                tab === x.key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900",
              )}
            >
              {label}
              {badge !== null && badge > 0 && <span className="rounded-full bg-slate-100 px-2 text-xs text-slate-600 num">{badge}</span>}
            </Link>
          );
        })}
      </nav>

      <Card>
        {tab === "overview" && (
          <>
            {mold.clonedFromNo && <p className="mb-3 text-sm text-slate-500">{t("molds.clonedFrom", { no: mold.clonedFromNo })}</p>}
            <TaskStrip moldId={mold.id} tasks={tasks.filter((x) => x.status !== "cancelled")} />
            <MoldOverviewForm mold={mold} editable={edit} showMoney={office} />
          </>
        )}
        {tab === "process" && (
          <TasksEditor
            moldId={mold.id}
            tasks={tasks}
            processes={processes}
            equipment={equipment}
            workers={workers}
            parts={parts.map((p) => ({ id: p.id, label: [p.part_no, p.name].filter(Boolean).join(" ") }))}
            templates={templates.map((x) => ({ id: x.id, name: x.name, die_type: x.die_type }))}
            defaultTemplateId={(templates.find((x) => x.die_type === mold.die_type) ?? templates[0])?.id ?? ""}
            editable={edit}
            calendar={calendarOf(ctx.company)}
            due={mold.due_date}
            today={today}
            bufferDays={ctx.company.due_buffer_days ?? 2}
          />
        )}
        {tab === "parts" && <PartsEditor moldId={mold.id} parts={parts} editable={edit} />}
        {tab === "work" && logRefs && (
          <WorkLogTable
            rows={logs}
            date={null}
            groupBy="worker"
            editable={edit}
            workers={logRefs.workers}
            equipment={logRefs.equipment}
            defectTypes={logRefs.defectTypes}
            entry={null}
          />
        )}
        {tab === "procurement" && (
          <div className="space-y-3">
            {edit && (
              <div className="flex flex-wrap gap-2">
                <Link href={`/procurement/new?mold=${mold.id}`} className={buttonClass("primary")}>
                  {t("procurement.moldTabNew")}
                </Link>
                <Link href={`/molds/${mold.id}?tab=parts`} className={buttonClass("secondary")}>
                  {t("molds.tabs.parts")}
                </Link>
              </div>
            )}
            {pos.length === 0 ? <p className="py-6 text-center text-slate-500">{t("procurement.moldTabEmpty")}</p> : <PoTable rows={pos} today={today} showMold={false} />}
          </div>
        )}
        {tab === "changes" && (
          <div className="space-y-3">
            {edit && (
              <div className="flex flex-wrap gap-2">
                <Link href={`/changes/new?mold=${mold.id}`} className={buttonClass("primary")}>
                  {t("changes.moldTabNew")}
                </Link>
              </div>
            )}
            {changes.length === 0 ? <p className="py-6 text-center text-slate-500">{t("changes.moldTabEmpty")}</p> : <ChangeTable rows={changes} today={today} showMold={false} />}
          </div>
        )}
        {tab === "cost" && costDetail && (
          <div className="space-y-4">
            <CostSummary cost={costDetail.cost} detailHref={`/costs/${mold.id}`} />
            <CompositionBar cost={costDetail.cost} hrefFor={(k) => `/costs/${mold.id}?tab=${k}#evidence`} />
          </div>
        )}
        {tab === "docs" && <DocumentsPanel moldId={mold.id} docs={docs} editable={edit} maxBytes={MAX_UPLOAD_BYTES} />}
      </Card>

      {isAdmin && mold.status !== "cancelled" && (
        <form action={cancelMold} className="mt-6 flex justify-end">
          <input type="hidden" name="mold_id" value={mold.id} />
          <ConfirmButton variant="danger" message={t("molds.cancelConfirm", { no: mold.mold_no })}>
            {t("molds.cancel")}
          </ConfirmButton>
        </form>
      )}
    </>
  );
}

function TaskStrip({ moldId, tasks }: { moldId: string; tasks: { id: string; processName: string; status: string }[] }) {
  if (tasks.length === 0) return null;
  const tone: Record<string, string> = {
    done: "bg-ok/15 text-ok border-ok/30",
    in_progress: "bg-brand-50 text-brand-700 border-brand-200",
    paused: "bg-warn/10 text-warn border-warn/30",
    waiting: "bg-slate-50 text-slate-500 border-slate-200",
  };
  return (
    <div className="mb-5">
      <p className="mb-2 text-sm font-semibold text-slate-600">{t("molds.tasks.summary")}</p>
      <Link href={`/molds/${moldId}?tab=process`} className="flex flex-wrap gap-1.5">
        {tasks.map((x) => (
          <span key={x.id} className={cx("rounded-md border px-2 py-1 text-xs font-medium", tone[x.status])} title={t(`enums.taskStatus.${x.status}`)}>
            {x.processName}
          </span>
        ))}
      </Link>
    </div>
  );
}

function Box({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 text-[17px] font-semibold">{children}</div>
    </div>
  );
}
