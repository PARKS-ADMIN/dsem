import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { TemplateFullEditor } from "@/components/settings/template-full-editor";
import { Alert, Button, Card, PageHeader, cx } from "@/components/ui";
import { copyTemplate, createTemplate, deactivateTemplate } from "@/lib/actions/templates";
import { requireMember } from "@/lib/auth";
import { getProcessOptions, getTemplatesFull } from "@/lib/data/templates";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("templates.title") };
export const instant = false;

/** S33 공정 템플릿 */
export default async function TemplatesSettingsPage({ searchParams }: PageProps<"/settings/templates">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const [templates, processes] = await Promise.all([getTemplatesFull(ctx.company.id), getProcessOptions(ctx.company.id)]);
  const current = templates.find((x) => x.id === sp.t) ?? templates[0];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/settings" className="text-brand-700 hover:underline">
          ← {t("common.back")}
        </Link>
      </p>
      <PageHeader
        title={t("templates.title")}
        description={t("templates.description")}
        actions={
          <form action={createTemplate}>
            <Button type="submit">{t("templates.new")}</Button>
          </form>
        }
      />
      {sp.off && (
        <div className="mb-4">
          <Alert tone="ok">{t("templates.deleted")}</Alert>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <nav aria-label={t("templates.list")} className="flex flex-wrap gap-2 lg:flex-col">
          {templates.map((tp) => (
            <Link
              key={tp.id}
              href={`/settings/templates?t=${tp.id}`}
              aria-current={tp.id === current?.id ? "page" : undefined}
              className={cx(
                "flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 text-[15px] font-semibold",
                tp.id === current?.id ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <span className="truncate">{tp.name}</span>
              <span className="text-xs font-normal opacity-80">{tp.steps.length}</span>
            </Link>
          ))}
        </nav>
        {current ? (
          <Card>
            <TemplateFullEditor template={current} processes={processes} />
            <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <form action={copyTemplate}>
                <input type="hidden" name="id" value={current.id} />
                <input type="hidden" name="name" value={current.name} />
                <Button type="submit" variant="secondary">
                  {t("templates.copy")}
                </Button>
              </form>
              <form action={deactivateTemplate}>
                <input type="hidden" name="id" value={current.id} />
                <ConfirmButton variant="danger" message={t("templates.deleteConfirm", { name: current.name })}>
                  {t("templates.delete")}
                </ConfirmButton>
              </form>
            </div>
          </Card>
        ) : (
          <Alert tone="info">{t("templates.empty")}</Alert>
        )}
      </div>
    </>
  );
}
