"use client";
import { AiSearch } from "@/components/ai/search-panel";
import { AppBanners } from "@/components/app-banners";
import {
  Boxes,
  CalendarRange,
  ClipboardList,
  FileClock,
  Gauge,
  Home,
  LineChart,
  Menu,
  MonitorDot,
  PackageSearch,
  Settings,
  ShoppingCart,
  Tablet,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { NotificationBell, type BellItem } from "@/components/notification-bell";
import { cx } from "@/components/ui";
import type { NavIcon } from "@/lib/nav";

const ICONS: Record<NavIcon, typeof Home> = {
  home: Home,
  shop: Tablet,
  orders: ShoppingCart,
  molds: Boxes,
  schedule: CalendarRange,
  dispatch: Users,
  workLogs: ClipboardList,
  procurement: PackageSearch,
  changes: FileClock,
  costs: Wallet,
  monitor: MonitorDot,
  equipment: Gauge,
  report: LineChart,
  settings: Settings,
};

export interface ShellNavItem {
  key: NavIcon;
  href: string;
  label: string;
  milestone?: string;
  also?: string[];
}

export interface ShellProps {
  items: ShellNavItem[];
  soonLabel: string;
  companyName: string;
  companies: { id: string; name: string }[];
  currentCompanyId: string;
  switchLabel: string;
  switchAction: (formData: FormData) => Promise<void>;
  userName: string;
  roleLabel: string;
  unread: number;
  bellItems: BellItem[];
  bellLabels: { title: string; empty: string; markAll: string; all: string; unreadAria: string };
  markAllAction: () => Promise<void>;
  bannerLabels: { offline: string; newVersion: string; reload: string };
  searchPlaceholder: string;
  aiExamples: string[];
  logoutLabel: string;
  logoutAction: () => Promise<void>;
  children: ReactNode;
}

export function AppShell(props: ShellProps) {
  const pathname = usePathname();
  // 메뉴를 연 화면 주소를 기억한다. 다른 화면으로 이동하면 자동으로 닫힌다.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const setOpen = (v: boolean) => setOpenedAt(v ? pathname : null);

  const nav = (
    <nav aria-label="주 메뉴" className="flex flex-col gap-0.5 p-3">
      {props.items.map((item) => {
        const Icon = ICONS[item.key];
        const active =
          item.href === "/"
            ? pathname === "/"
            : [item.href, ...(item.also ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`));
        if (item.milestone) {
          return (
            <span
              key={item.key}
              className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-[15px] text-slate-400"
              title={`${props.soonLabel} (${item.milestone})`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              <span className="flex-1">{item.label}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">{item.milestone}</span>
            </span>
          );
        }
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium",
              active ? "bg-brand-600 text-white" : "text-slate-700 hover:bg-slate-100",
            )}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      {/* 데스크톱 메뉴 */}
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto border-r border-slate-200 bg-white md:flex">
        <div className="flex h-16 items-center px-4">
          <Logo />
        </div>
        {nav}
      </aside>

      {/* 모바일·태블릿 메뉴 */}
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <button className="absolute inset-0 bg-slate-900/40" aria-label="메뉴 닫기" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between px-4">
              <Logo />
              <button className="rounded-lg p-2 hover:bg-slate-100" aria-label="메뉴 닫기" onClick={() => setOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-3 backdrop-blur md:px-6">
          <button className="rounded-lg p-2 hover:bg-slate-100 md:hidden" aria-label="메뉴 열기" onClick={() => setOpen(true)}>
            <Menu className="h-6 w-6" />
          </button>

          {props.companies.length > 1 ? (
            <form action={props.switchAction} className="flex items-center gap-1">
              <label className="sr-only" htmlFor="company-switch">
                {props.switchLabel}
              </label>
              <select
                id="company-switch"
                name="company_id"
                defaultValue={props.currentCompanyId}
                onChange={(e) => e.currentTarget.form?.requestSubmit()}
                className="max-w-48 truncate rounded-lg border border-slate-200 bg-white px-2 py-2 text-[15px] font-bold"
              >
                {props.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </form>
          ) : (
            <span className="max-w-48 truncate text-[15px] font-bold">{props.companyName}</span>
          )}

          {/* S95 AI 검색 (Ctrl+K) */}
          <div className="ml-auto flex w-full max-w-xl justify-end lg:mx-auto lg:ml-auto">
            <AiSearch placeholder={props.searchPlaceholder} examples={props.aiExamples} />
          </div>

          <div className="flex items-center gap-1">
            <NotificationBell unread={props.unread} items={props.bellItems} labels={props.bellLabels} markAllAction={props.markAllAction} />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-tight">{props.userName}</p>
              <p className="text-xs text-slate-500">{props.roleLabel}</p>
            </div>
            <form action={props.logoutAction}>
              <button type="submit" className="ml-1 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                {props.logoutLabel}
              </button>
            </form>
          </div>
        </header>

        <AppBanners offlineText={props.bannerLabels.offline} newVersionText={props.bannerLabels.newVersion} reloadLabel={props.bannerLabels.reload} />
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{props.children}</main>
      </div>
    </div>
  );
}

