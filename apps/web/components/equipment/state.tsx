import { cx } from "@/components/ui";
import { t } from "@/lib/i18n";
import type { EquipmentState } from "@mes/core";

export const stateColor: Record<EquipmentState, string> = {
  running: "bg-ok",
  idle: "bg-slate-400",
  stopped: "bg-bad",
  off: "bg-slate-200",
};

const stateBox: Record<EquipmentState, string> = {
  running: "border-green-300 bg-green-50 text-green-800",
  idle: "border-slate-300 bg-slate-50 text-slate-700",
  stopped: "border-red-300 bg-red-50 text-red-800",
  off: "border-slate-200 bg-white text-slate-500",
};

/** 설비 상태 표시 (가동 초록 / 대기 회색 / 정지 빨강 / 꺼짐 연회색) */
export function StateBadge({ state, large }: { state: EquipmentState; large?: boolean }) {
  return (
    <span
      data-state={state}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border font-bold",
        large ? "px-3 py-1 text-base" : "px-2.5 py-0.5 text-sm",
        stateBox[state],
      )}
    >
      <span className={cx("h-2.5 w-2.5 rounded-full", stateColor[state], state === "running" && "animate-pulse")} aria-hidden />
      {t(`equipment.state.${state}`)}
    </span>
  );
}

/** 경과 시간 "2시간 5분째" */
export function elapsedText(startedAt: string, nowMs: number): string {
  const m = Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 60_000));
  return m >= 60 ? t("equipment.elapsed", { h: Math.floor(m / 60), m: m % 60 }) : t("equipment.elapsedMin", { m });
}
