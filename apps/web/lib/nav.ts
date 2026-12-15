import type { Role } from "@/lib/types";

export type NavIcon =
  | "home"
  | "orders"
  | "molds"
  | "schedule"
  | "dispatch"
  | "workLogs"
  | "procurement"
  | "changes"
  | "costs"
  | "monitor"
  | "equipment"
  | "report"
  | "settings"
  | "shop";

export interface NavItem {
  key: NavIcon;
  href: string;
  roles: Role[];
  /** 아직 안 만든 메뉴면 어느 단계에서 열리는지 */
  milestone?: string;
}

const ALL: Role[] = ["admin", "manager", "executive", "worker"];
const OFFICE: Role[] = ["admin", "manager", "executive"];

/** 왼쪽 메뉴 (PRD 7.0). 새 화면을 만들면 milestone 을 지운다. */
export const NAV_ITEMS: NavItem[] = [
  { key: "home", href: "/", roles: ALL },
  { key: "shop", href: "/shop", roles: ["worker", "admin", "manager"], milestone: "M2" },
  { key: "orders", href: "/orders", roles: OFFICE, milestone: "M1" },
  { key: "molds", href: "/molds", roles: ALL, milestone: "M1" },
  { key: "schedule", href: "/schedule", roles: OFFICE, milestone: "M2" },
  { key: "dispatch", href: "/dispatch", roles: ["admin", "manager"], milestone: "M2" },
  { key: "workLogs", href: "/work-logs", roles: OFFICE, milestone: "M2" },
  { key: "procurement", href: "/procurement", roles: OFFICE, milestone: "M4" },
  { key: "changes", href: "/changes", roles: ALL, milestone: "M4" },
  { key: "costs", href: "/costs", roles: OFFICE, milestone: "M4" },
  { key: "monitor", href: "/monitor", roles: ALL, milestone: "M3" },
  { key: "equipment", href: "/equipment", roles: ALL, milestone: "M3" },
  { key: "report", href: "/report", roles: OFFICE, milestone: "M5" },
  { key: "settings", href: "/settings", roles: ["admin", "manager"] },
];

export function navFor(role: Role) {
  return NAV_ITEMS.filter((i) => i.roles.includes(role));
}
