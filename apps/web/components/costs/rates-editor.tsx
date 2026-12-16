"use client";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Card, CardTitle, Input } from "@/components/ui";
import { saveRates } from "@/lib/actions/costs";
import { won } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { ActionState } from "@/lib/types";

export interface RateTarget {
  key: string;
  label: string;
  targetType: "company" | "process" | "equipment";
  targetId: string;
  current: number | null;
  /** 앞으로 적용될 값 (적용 시작일이 오늘 뒤) */
  upcoming: { rate: number; from: string } | null;
}

type Edit = { rate: string; from: string };

/** S72 임률 설정: 회사 기본 / 공정별 / 설비별. 새 값을 넣은 줄만 적용 시작일부터 저장 */
export function RatesEditor({ groups, today }: { groups: { title: string; help: string; rows: RateTarget[] }[]; today: string }) {
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [state, action, pending] = useActionState<ActionState, FormData>(saveRates, {});
  const set = (k: string, patch: Partial<Edit>) => setEdits((e) => ({ ...e, [k]: { rate: e[k]?.rate ?? "", from: e[k]?.from ?? today, ...patch } }));
  const all = groups.flatMap((g) => g.rows);
  const changed = all.filter((r) => (edits[r.key]?.rate ?? "") !== "");

  function submit() {
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify(
        changed.map((r) => ({ target_type: r.targetType, target_id: r.targetId, rate: Math.round(Number(edits[r.key].rate)), from: edits[r.key].from || today })),
      ),
    );
    startTransition(() => action(fd));
    setEdits({});
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {groups.map((g) => (
        <Card key={g.title}>
          <CardTitle>{g.title}</CardTitle>
          <p className="-mt-2 mb-3 text-[14px] text-slate-600">{g.help}</p>
          {g.rows.length === 0 ? (
            <p className="text-slate-500">{t("common.none")}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[720px] text-[15px]">
                <thead className="bg-slate-50 text-left text-sm text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">{t("costs.rateTarget")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t("costs.rateNow")}</th>
                    <th className="w-44 px-3 py-2 font-semibold">{t("costs.rateNew")}</th>
                    <th className="w-44 px-3 py-2 font-semibold">{t("costs.rateFrom")}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.key} className="border-t border-slate-100" data-testid="rate-row" data-target={r.key}>
                      <td className="px-3 py-1.5 font-semibold">{r.label}</td>
                      <td className="px-3 py-1.5 text-right num">
                        {r.current == null ? <span className="text-slate-400">{t("costs.rateNone")}</span> : won(r.current)}
                        {r.upcoming && (
                          <span className="block text-xs text-brand-700">{t("costs.rateUpcoming", { rate: won(r.upcoming.rate), from: r.upcoming.from })}</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`${t("costs.rateNew")} ${r.label}`}
                          type="number"
                          min={0}
                          step={1000}
                          inputMode="numeric"
                          className="num"
                          value={edits[r.key]?.rate ?? ""}
                          onChange={(e) => set(r.key, { rate: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`${t("costs.rateFrom")} ${r.label}`}
                          type="date"
                          value={edits[r.key]?.from ?? today}
                          disabled={(edits[r.key]?.rate ?? "") === ""}
                          onChange={(e) => set(r.key, { from: e.target.value })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.message}</Alert>}
      <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
        <Button type="submit" disabled={pending || changed.length === 0}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
        <span className="text-sm text-slate-600">{t("costs.rateRule")}</span>
      </div>
    </form>
  );
}
