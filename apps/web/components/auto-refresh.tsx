"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { t } from "@/lib/i18n";

/**
 * 화면을 몇 초마다 서버에서 다시 그린다 (설비 현황·모니터링. 3초마다 다시 그려서 5초 안 반영 — D-034).
 * 창이 안 보일 때(다른 탭·화면 꺼짐)는 멈춘다.
 */
export function AutoRefresh({ seconds = 3 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => window.clearInterval(id);
  }, [router, seconds]);
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-500" role="status">
      <span className="h-2 w-2 animate-pulse rounded-full bg-ok" aria-hidden />
      {t("equipment.liveHint")}
    </span>
  );
}
