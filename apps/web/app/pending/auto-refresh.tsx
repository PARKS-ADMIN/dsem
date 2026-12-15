"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** 10초마다 서버에서 승인 여부를 다시 확인한다. 승인되면 서버가 홈으로 보낸다. */
export function AutoRefresh({ label, intervalMs = 10_000 }: { label: string; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);
  return <p className="mt-4 text-sm text-slate-500">{label}</p>;
}
