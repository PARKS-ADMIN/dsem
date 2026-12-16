import type { Metadata } from "next";
import { ConfirmButton } from "@/components/confirm-button";
import { ApiKeyForm } from "@/components/settings/api-key-form";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { revokeApiKey } from "@/lib/actions/api-keys";
import { requireMember } from "@/lib/auth";
import { getSiteUrl } from "@/lib/env";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: t("apiKeys.title") };
export const instant = false;

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** 설정 › 설비 연동 API 키 (PRD S100, F3-4) — 관리자만 */
export default async function ApiKeysPage() {
  const ctx = await requireMember({ roles: ["admin"] });
  const supabase = await createClient();
  const [{ data: keys }, { data: equipment }] = await Promise.all([
    supabase.from("api_keys").select("id,name,key_prefix,created_at,last_used_at,revoked_at").eq("company_id", ctx.company.id).order("created_at", { ascending: false }),
    supabase.from("equipment").select("code,name").eq("company_id", ctx.company.id).eq("active", true).order("sort").order("code"),
  ]);
  const url = `${getSiteUrl()}/api/v1/equipment/events`;
  const example = `curl -X POST ${url} \\
  -H "x-api-key: dsem_..." \\
  -H "content-type: application/json" \\
  -d '{"equipment_code":"${equipment?.[0]?.code ?? "MCT-01"}","event":"RUN","program":"O1234"}'`;

  return (
    <>
      <PageHeader title={t("apiKeys.title")} description={t("apiKeys.help")} />
      <div className="space-y-6">
        <Card>
          <CardTitle>{t("apiKeys.new")}</CardTitle>
          <ApiKeyForm />
        </Card>

        <Card>
          <CardTitle>{t("apiKeys.list")}</CardTitle>
          {(keys ?? []).length === 0 ? (
            <p className="text-slate-500">{t("apiKeys.none")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200" data-testid="api-key-list">
              {(keys ?? []).map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-3 p-3">
                  <span className="text-[15px] font-semibold">{k.name}</span>
                  <code className="font-mono text-sm text-slate-500">{k.key_prefix}…</code>
                  <span className="text-sm text-slate-500">
                    {t("apiKeys.createdAt")} {fmt(k.created_at)} · {t("apiKeys.lastUsed")} {k.last_used_at ? fmt(k.last_used_at) : t("apiKeys.never")}
                  </span>
                  {k.revoked_at ? (
                    <span className="ml-auto text-sm font-semibold text-slate-500">{t("apiKeys.revoked")}</span>
                  ) : (
                    <form action={revokeApiKey} className="ml-auto">
                      <input type="hidden" name="id" value={k.id} />
                      <ConfirmButton variant="danger" message={t("apiKeys.revokeConfirm", { name: k.name })}>
                        {t("apiKeys.revoke")}
                      </ConfirmButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>{t("apiKeys.guide")}</CardTitle>
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-slate-700">
            <li>{t("apiKeys.step1")}</li>
            <li>{t("apiKeys.step2")}</li>
            <li>{t("apiKeys.step3")}</li>
          </ol>
          <p className="mt-4 text-sm font-semibold text-slate-600">{t("apiKeys.address")}</p>
          <code className="block break-all rounded bg-slate-100 px-3 py-2 font-mono text-sm">POST {url}</code>
          <p className="mt-4 text-sm font-semibold text-slate-600">{t("apiKeys.example")}</p>
          <pre className="overflow-x-auto rounded bg-slate-900 px-3 py-2 font-mono text-[13px] text-slate-100">{example}</pre>
          <p className="mt-3 text-sm text-slate-600">{t("apiKeys.events")}</p>
          <p className="mt-4 text-sm font-semibold text-slate-600">{t("apiKeys.codes")}</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {(equipment ?? []).map((e) => (
              <li key={e.code} className="rounded border border-slate-200 px-2 py-1 text-sm">
                <code className="font-mono">{e.code}</code> <span className="text-slate-500">{e.name}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
