import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { AUDIT_TABLES, listAudit } from "@/lib/data/audit";
import { getMemberOptions } from "@/lib/data/molds";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("audit.title") };
export const instant = false;

const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const dateOk = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const uuidOk = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

function daysAgo(today: string, n: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** S62 변경 기록(감사로그) 전체 보기. ?table=…&row=… 이면 그 데이터 하나의 기록만 */
export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireMember({ roles: ["admin", "manager", "executive"] });
  const sp = await searchParams;
  const today = kstToday();
  const table = AUDIT_TABLES.includes(str(sp.table) as (typeof AUDIT_TABLES)[number]) || str(sp.table) === "purchase_order_items" ? str(sp.table) : undefined;
  const row = uuidOk(str(sp.row));
  const userId = uuidOk(str(sp.user));
  // 데이터 하나를 볼 때는 기간 없이 전부, 아니면 기본 최근 30일
  const from = dateOk(str(sp.from)) ?? (row ? undefined : daysAgo(today, 30));
  const to = dateOk(str(sp.to));
  const [entries, members] = await Promise.all([listAudit(ctx.company.id, { table, row, userId, from, to }), getMemberOptions(ctx.company.id)]);
  const target = row ? entries.find((e) => e.target)?.target : undefined;

  return (
    <>
      {ctx.role !== "executive" && (
        <p className="mb-2 text-sm">
          <Link href="/settings" className="text-brand-700 hover:underline">
            ← {t("settings.title")}
          </Link>
        </p>
      )}
      <PageHeader
        title={row ? t("audit.rowTitle", { target: target ?? "" }) : t("audit.title")}
        description={row ? t("audit.rowHelp") : t("audit.description")}
        actions={
          row && (
            <Link href="/settings/audit" className={buttonClass("secondary")}>
              {t("audit.showAll")}
            </Link>
          )
        }
      />

      {!row && (
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
          <label className="flex items-center gap-1 text-sm text-slate-600">
            <Input type="date" name="from" defaultValue={from ?? ""} aria-label={t("audit.from")} className="w-40" />~
            <Input type="date" name="to" defaultValue={to ?? ""} aria-label={t("audit.to")} className="w-40" />
          </label>
          <Select name="user" defaultValue={userId ?? ""} aria-label={t("audit.who")} className="max-w-40">
            <option value="">{t("audit.allUsers")}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
          <Select name="table" defaultValue={table ?? ""} aria-label={t("audit.target")} className="max-w-44">
            <option value="">{t("audit.allTables")}</option>
            {AUDIT_TABLES.map((x) => (
              <option key={x} value={x}>
                {t(`audit.tables.${x}`)}
              </option>
            ))}
          </Select>
          <button type="submit" className={buttonClass("primary")}>
            {t("common.filter")}
          </button>
        </form>
      )}

      {entries.length === 0 ? (
        <Alert>{t("audit.empty")}</Alert>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-[15px]" data-testid="audit-table">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="w-40 px-3 py-2 font-semibold">{t("audit.at")}</th>
                <th className="w-28 px-3 py-2 font-semibold">{t("audit.who")}</th>
                <th className="w-56 px-3 py-2 font-semibold">{t("audit.target")}</th>
                <th className="px-3 py-2 font-semibold">{t("audit.what")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 align-top" data-testid="audit-row" data-table={e.table} data-action={e.action}>
                  <td className="px-3 py-2 text-sm num">{new Date(e.at).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16)}</td>
                  <td className="px-3 py-2">{e.who}</td>
                  <td className="px-3 py-2">
                    <span className="text-sm text-slate-500">{e.tableLabel}</span>{" "}
                    {e.href ? (
                      <Link href={e.href} className="font-semibold text-brand-700 hover:underline">
                        {e.target}
                      </Link>
                    ) : (
                      <span className="font-semibold">{e.target}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {e.action === "update" ? (
                      <ul className="space-y-0.5">
                        {e.changes.map((c) => (
                          <li key={c.field} data-testid="audit-change" data-field={c.field}>
                            <span className="font-semibold">{c.label}</span>{" "}
                            <span className="text-slate-500 line-through decoration-slate-300">{c.before}</span> → <span className="font-semibold text-brand-800">{c.after}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Badge tone={e.action === "insert" ? "ok" : "bad"}>{t(`audit.actions.${e.action}`)}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {entries.length >= 300 && <p className="p-3 text-sm text-slate-500">{t("audit.limit")}</p>}
        </div>
      )}
    </>
  );
}
