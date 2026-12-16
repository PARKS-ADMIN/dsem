"use client";
import { RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** 오프라인 배너 + 새 버전 배너 (PRD 7.1 상단, D-076) */
export function AppBanners(props: { offlineText: string; newVersionText: string; reloadLabel: string; showOffline?: boolean }) {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [newVersion, setNewVersion] = useState(false);

  useEffect(() => {
    const mine = process.env.APP_VERSION;
    if (!mine) return;
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const r = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const { version } = (await r.json()) as { version?: string };
        if (version && version !== mine) setNewVersion(true);
      } catch {
        /* 다음에 다시 */
      }
    };
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    void check();
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return (
    <>
      {newVersion && (
        <div data-testid="new-version-banner" role="status" className="flex items-center justify-center gap-3 bg-brand-700 px-4 py-2 text-[15px] text-white">
          <span>{props.newVersionText}</span>
          <button
            type="button"
            data-testid="new-version-reload"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-bold text-brand-800"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
            {props.reloadLabel}
          </button>
        </div>
      )}
      {props.showOffline !== false && !online && (
        <div data-testid="app-offline-banner" role="alert" className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-[15px] font-semibold text-amber-900">
          <WifiOff className="h-4 w-4" aria-hidden />
          {props.offlineText}
        </div>
      )}
    </>
  );
}
