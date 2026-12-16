import type { Metadata } from "next";
import Link from "next/link";
import { RatesEditor, type RateTarget } from "@/components/costs/rates-editor";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getRateSettings, type RateHistoryRow } from "@/lib/data/costs";
import { kstToday, won } from "@/lib/format";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("costs.ratesTitle") };
export const instant = false;

/** 지금 적용 중인 값과 앞으로 적용될 값 */
function state(history: RateHistoryRow[], type: string, id: string | null, today: string) {
  const mine = history.filter((h) => h.targetType === type && h.targetId === id); // 적용 시작일 늦은 순
  const current = mine.find((h) => h.effectiveFrom <= today) ?? null;
  const upcoming = [...mine].reverse().find((h) => h.effectiveFrom > today) ?? null;
  return { current: current?.rate ?? null, upcoming: upcoming ? { rate: upcoming.rate, from: upcoming.effectiveFrom } : null };
}

/** S72 임률 설정 — 설비별 → 공정별 → 회사 기본 순서로 쓰인다 (PRD 10.4) */
export default async function RatesPage() {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const today = kstToday();
  const s = await getRateSettings(ctx.company.id);
  const row = (type: RateTarget["targetType"], id: string | null, label: string): RateTarget => ({
    key: `${type}:${id ?? ""}`,
    label,
    targetType: type,
    targetId: id ?? "",
    ...state(s.history, type, id, today),
  });

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/settings" className="text-brand-700 hover:underline">
          ← {t("settings.title")}
        </Link>
      </p>
      <PageHeader title={t("costs.ratesTitle")} description={t("costs.ratesHelp")} />
      <RatesEditor
        today={today}
        groups={[
          { title: t("costs.rateCompany"), help: t("costs.rateCompanyHelp"), rows: [row("company", null, t("costs.rateCompanyRow"))] },
          { title: t("costs.rateProcess"), help: t("costs.rateProcessHelp"), rows: s.processes.map((p) => row("process", p.id, p.name)) },
          { title: t("costs.rateEquipment"), help: t("costs.rateEquipmentHelp"), rows: s.equipment.map((e) => row("equipment", e.id, e.name)) },
        ]}
      />

      <Card className="mt-6">
        <div id="history" />
        <CardTitle>{t("costs.rateHistory")}</CardTitle>
        {s.history.length === 0 ? (
          <p className="text-slate-500">{t("common.none")}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-[15px]" data-testid="rate-history">
              <thead className="bg-slate-50 text-left text-sm text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">{t("costs.rateFrom")}</th>
                  <th className="px-3 py-2 font-semibold">{t("costs.rateKind")}</th>
                  <th className="px-3 py-2 font-semibold">{t("costs.rateTarget")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t("costs.ratePerHour")}</th>
                  <th className="px-3 py-2 font-semibold">{t("costs.rateSavedAt")}</th>
                </tr>
              </thead>
              <tbody>
                {s.history.map((h) => (
                  <tr key={h.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 num">
                      {h.effectiveFrom}
                      {h.effectiveFrom > today && <span className="ml-1 text-xs text-brand-700">{t("costs.rateFuture")}</span>}
                    </td>
                    <td className="px-3 py-2">{t(`costs.rateKinds.${h.targetType}`)}</td>
                    <td className="px-3 py-2">{h.targetType === "company" ? t("costs.rateCompanyRow") : h.targetName || t("audit.deletedRef")}</td>
                    <td className="px-3 py-2 text-right num">{won(h.rate)}</td>
                    <td className="px-3 py-2 text-sm text-slate-500 num">{new Date(h.createdAt).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
