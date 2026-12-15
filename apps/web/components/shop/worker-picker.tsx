"use client";
import { Delete, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, cx } from "@/components/ui";
import { kioskLogin } from "@/lib/actions/shop";
import { t } from "@/lib/i18n";

/** 현장 단말: 작업자 이름 타일 → PIN 4자리 (PRD S40, 3회 틀리면 30초 잠금) */
export function WorkerPicker({ workers }: { workers: { id: string; name: string }[] }) {
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);

  if (workers.length === 0) return <Alert tone="warn">{t("kiosk.noWorkers")}</Alert>;

  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">{t("kiosk.whoAreYou")}</h1>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {workers.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              onClick={() => setPicked(w)}
              className="flex h-24 w-full items-center justify-center rounded-2xl border-2 border-slate-200 bg-white text-2xl font-bold shadow-sm active:bg-brand-50 hover:border-brand-500"
            >
              {w.name}
            </button>
          </li>
        ))}
      </ul>
      {picked && <PinPad worker={picked} onClose={() => setPicked(null)} />}
    </>
  );
}

function PinPad({ worker, onClose }: { worker: { id: string; name: string }; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function press(d: string) {
    if (pending || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    setMsg(null);
    if (next.length === 4) {
      start(async () => {
        const r = await kioskLogin(worker.id, next);
        if (r.result === "ok") return; // 화면이 새로 그려진다
        setPin("");
        setMsg(
          r.result === "locked"
            ? t("kiosk.locked")
            : r.result === "no_pin"
              ? t("kiosk.noPin")
              : r.result === "no_device"
                ? t("kiosk.noDevice")
                : t("kiosk.wrongPin"),
        );
      });
    }
  }

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label={t("kiosk.pinTitle", { name: worker.name })}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center">
          <h2 className="flex-1 text-xl font-bold">{t("kiosk.pinTitle", { name: worker.name })}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg p-2 hover:bg-slate-100">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="mb-4 flex justify-center gap-4" aria-live="polite" aria-label={t("kiosk.pinEntered", { n: pin.length })}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cx("h-5 w-5 rounded-full border-2 border-brand-600", i < pin.length && "bg-brand-600")} />
          ))}
        </div>
        {msg && (
          <div className="mb-3">
            <Alert tone="bad">{msg}</Alert>
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          {keys.map((k) => (
            <PadKey key={k} label={k} onClick={() => press(k)} disabled={pending} />
          ))}
          <span />
          <PadKey label="0" onClick={() => press("0")} disabled={pending} />
          <button
            type="button"
            aria-label={t("kiosk.backspace")}
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="flex h-16 items-center justify-center rounded-xl bg-slate-100 active:bg-slate-200"
          >
            <Delete className="h-7 w-7" />
          </button>
        </div>
      </div>
    </div>
  );
}

function PadKey({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-16 rounded-xl bg-slate-100 text-3xl font-bold active:bg-brand-100 disabled:opacity-50"
    >
      {label}
    </button>
  );
}
