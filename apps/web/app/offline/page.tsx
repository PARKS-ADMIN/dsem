import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { Logo } from "@/components/logo";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("pwa.offlineTitle") };

/** 인터넷이 끊긴 채 화면을 열었을 때 보여 주는 화면 (서비스 워커가 미리 저장해 둔다, D-075) */
export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-slate-50 p-6 text-center">
      <Logo />
      <WifiOff className="h-12 w-12 text-slate-400" aria-hidden />
      <h1 className="text-xl font-bold">{t("pwa.offlineTitle")}</h1>
      <p className="max-w-md text-[15px] text-slate-600">{t("pwa.offlineBody")}</p>
      {/* 자바스크립트 없이도 되도록 그냥 링크로 다시 열기 */}
      <a href="" className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-5 text-[15px] font-semibold text-white">
        {t("pwa.retry")}
      </a>
    </main>
  );
}
