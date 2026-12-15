"use client";
import { X } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, Button, cx } from "@/components/ui";
import { endDowntime, startDowntime } from "@/lib/actions/shop";
import type { ShopRefs } from "@/lib/data/shop";
import { t } from "@/lib/i18n";

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });

/** S42 설비 비가동 등록: 설비 · 사유 큰 버튼 · 메모 → [비가동 시작] / 진행 중이면 [비가동 끝] */
export function DowntimeDialog({ refs, onClose }: { refs: ShopRefs; onClose: () => void }) {
  const [equipId, setEquipId] = useState<string>("");
  const [reasonId, setReasonId] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const openEvent = refs.openDowntime.find((d) => d.equipmentId === equipId);

  function begin() {
    setError(null);
    start(async () => {
      const r = await startDowntime({ equipmentId: equipId, reasonId, note });
      if (r.error) setError(r.error);
      else setDone(t("shop.downtime.started"));
    });
  }

  function finish(id: string) {
    setError(null);
    start(async () => {
      const r = await endDowntime(id);
      if (r.error) setError(r.error);
      else setDone(t("shop.downtime.ended"));
    });
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={t("shop.downtime.title")}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center">
          <h2 className="flex-1 text-2xl font-bold">{t("shop.downtime.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg p-2 hover:bg-slate-100">
            <X className="h-6 w-6" />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <Alert tone="ok">{done}</Alert>
            <Button type="button" size="lg" className="w-full" onClick={onClose}>
              {t("common.close")}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block font-semibold">{t("shop.downtime.equipment")}</span>
              <select
                value={equipId}
                onChange={(e) => setEquipId(e.target.value)}
                className="min-h-14 w-full rounded-xl border border-slate-300 bg-white px-3 text-lg"
              >
                <option value="">{t("shop.downtime.pickEquipment")}</option>
                {refs.equipment.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                    {refs.openDowntime.some((d) => d.equipmentId === e.id) ? ` (${t("shop.downtime.stopped")})` : ""}
                  </option>
                ))}
              </select>
            </label>

            {openEvent ? (
              <>
                <Alert tone="warn">{t("shop.downtime.openNow", { reason: openEvent.reasonName, time: timeOf(openEvent.startedAt) })}</Alert>
                <Button type="button" size="lg" className="min-h-16 w-full text-xl" disabled={pending} onClick={() => finish(openEvent.id)}>
                  {t("shop.downtime.end")}
                </Button>
              </>
            ) : (
              <>
                <fieldset>
                  <legend className="mb-1 font-semibold">{t("shop.downtime.reason")}</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {refs.downtimeReasons.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        aria-pressed={reasonId === r.id}
                        onClick={() => setReasonId(r.id)}
                        className={cx("min-h-14 rounded-xl border-2 text-lg font-semibold", reasonId === r.id ? "border-brand-600 bg-brand-50" : "border-slate-200")}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="block">
                  <span className="mb-1 block font-semibold">{t("shop.finish.memo")}</span>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="w-full rounded-xl border border-slate-300 p-3 text-lg" />
                </label>
                <Button type="button" size="lg" className="min-h-16 w-full text-xl" disabled={pending || !equipId || !reasonId} onClick={begin}>
                  {t("shop.downtime.start")}
                </Button>
              </>
            )}
            {error && <Alert tone="bad">{error}</Alert>}
          </div>
        )}
      </div>
    </div>
  );
}
