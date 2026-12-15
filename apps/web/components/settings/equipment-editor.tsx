"use client";
import { Plus, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Alert, Button, Input, Select } from "@/components/ui";
import { saveEquipment } from "@/lib/actions/settings";
import { t } from "@/lib/i18n";
import { EQUIPMENT_TYPES, type ActionState, type EquipmentType } from "@/lib/types";

export interface EquipmentRow {
  id?: string;
  code?: string;
  name: string;
  type: EquipmentType;
  rate: number | "";
  active: boolean;
}

const EXAMPLES: EquipmentRow[] = [
  { name: "MCT 1호기", type: "mct", rate: "", active: true },
  { name: "와이어컷 1호기", type: "wire_edm", rate: "", active: true },
  { name: "T/O 프레스 1호기", type: "press_tryout", rate: "", active: true },
];

/** 엑셀처럼 줄을 추가하고 바로 고치는 설비 표 (PRD S06-2, 설정 > 설비) */
export function EquipmentEditor({ initial, submitLabel }: { initial: EquipmentRow[]; submitLabel?: string }) {
  const [rows, setRows] = useState<EquipmentRow[]>(initial);
  const [state, action, pending] = useActionState<ActionState, FormData>(saveEquipment, {});

  // 저장 후 서버가 새 값(자동 코드 등)을 내려주면 표를 그 값으로 맞춘다 (props → state 동기화)
  const signature = initial.map((r) => `${r.id}:${r.code}:${r.name}:${r.type}:${r.rate}:${r.active}`).join("|");
  const [prevSignature, setPrevSignature] = useState(signature);
  if (signature !== prevSignature) {
    setPrevSignature(signature);
    setRows(initial);
  }

  const update = (i: number, patch: Partial<EquipmentRow>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        // <form action> 을 쓰면 React 가 저장 후 폼을 초기화해서 선택 상자가 첫 값으로 돌아간다. 직접 제출한다.
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="rows" value={JSON.stringify(rows.map((r) => ({ ...r, id: r.id ?? "" })))} />

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[640px] text-[15px]">
          <thead className="bg-slate-50 text-left text-sm text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">{t("onboarding.equipmentName")}</th>
              <th className="w-44 px-3 py-2 font-semibold">{t("onboarding.equipmentType")}</th>
              <th className="w-44 px-3 py-2 font-semibold">{t("onboarding.equipmentRate")}</th>
              <th className="w-28 px-3 py-2 font-semibold">{t("onboarding.equipmentCode")}</th>
              <th className="w-12 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                  <Button type="button" variant="secondary" onClick={() => setRows(EXAMPLES)}>
                    예시 3줄로 시작하기
                  </Button>
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r.id ?? `new-${i}`} className={r.active ? "border-t border-slate-100" : "border-t border-slate-100 opacity-50"}>
                <td className="px-2 py-1.5">
                  <Input aria-label={t("onboarding.equipmentName")} value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
                </td>
                <td className="px-2 py-1.5">
                  <Select aria-label={t("onboarding.equipmentType")} value={r.type} onChange={(e) => update(i, { type: e.target.value as EquipmentType })}>
                    {EQUIPMENT_TYPES.map((et) => (
                      <option key={et.value} value={et.value}>
                        {et.label}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-2 py-1.5">
                  <Input
                    aria-label={t("onboarding.equipmentRate")}
                    type="number"
                    min={0}
                    step={1000}
                    inputMode="numeric"
                    className="num"
                    placeholder="회사 기본값"
                    value={r.rate}
                    onChange={(e) => update(i, { rate: e.target.value === "" ? "" : Number(e.target.value) })}
                  />
                </td>
                <td className="px-3 py-1.5 font-mono text-sm text-slate-500">{r.code ?? "자동"}</td>
                <td className="px-2 py-1.5 text-center">
                  {r.id ? (
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={r.active ? "사용 안 함" : "다시 사용"}
                      title={r.active ? "사용 안 함" : "다시 사용"}
                      onClick={() => update(i, { active: !r.active })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" aria-label={t("common.delete")} onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => setRows((rs) => [...rs, { name: "", type: "mct", rate: "", active: true }])}>
          <Plus className="h-4 w-4" /> {t("onboarding.addRow")}
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("common.saving") : (submitLabel ?? t("common.save"))}
        </Button>
      </div>
      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {state.message && <Alert tone="ok">{state.message}</Alert>}
    </form>
  );
}
