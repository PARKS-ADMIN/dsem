"use client";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

export interface BellItem {
  id: string;
  title: string;
  body: string | null;
  read: boolean;
  time: string;
}

/** S101 상단 벨 → 목록 창 */
export function NotificationBell(props: {
  unread: number;
  items: BellItem[];
  labels: { title: string; empty: string; markAll: string; all: string; unreadAria: string };
  markAllAction: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        data-testid="bell"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={props.labels.unreadAria}
        className="relative rounded-lg p-2.5 hover:bg-slate-100"
      >
        <Bell className="h-5 w-5" />
        {props.unread > 0 && (
          <span
            data-testid="bell-count"
            className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-bad px-1 text-[11px] font-bold text-white"
          >
            {props.unread > 99 ? "99+" : props.unread}
          </span>
        )}
      </button>
      {open && (
        <div
          data-testid="bell-panel"
          role="dialog"
          aria-label={props.labels.title}
          className="absolute right-0 top-12 z-50 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-[15px] font-bold">{props.labels.title}</span>
            {props.unread > 0 && (
              <form action={props.markAllAction}>
                <button type="submit" data-testid="bell-mark-all" className="rounded-lg px-2 py-1 text-sm font-semibold text-brand-700 hover:bg-brand-50">
                  {props.labels.markAll}
                </button>
              </form>
            )}
          </div>
          {props.items.length === 0 ? (
            <p className="px-4 py-6 text-[15px] text-slate-500">{props.labels.empty}</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
              {props.items.map((n) => (
                <li key={n.id}>
                  <a
                    href={`/notifications/open/${n.id}`}
                    data-testid="bell-item"
                    data-read={n.read ? "1" : "0"}
                    className={cx("flex min-h-12 items-start gap-2 px-4 py-3 hover:bg-slate-50", !n.read && "bg-brand-50/60")}
                  >
                    <span className={cx("mt-2 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-brand-600")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cx("block text-sm", n.read ? "font-medium text-slate-700" : "font-semibold")}>{n.title}</span>
                      {n.body && <span className="block truncate text-[13px] text-slate-500">{n.body}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-slate-400 num">{n.time}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-slate-100 px-4 py-3 text-center text-sm font-semibold text-brand-700 hover:bg-slate-50">
            {props.labels.all}
          </Link>
        </div>
      )}
    </div>
  );
}
