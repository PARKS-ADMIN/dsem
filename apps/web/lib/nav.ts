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
  /** 이 메뉴에 속하는 다른 화면 주소 (메뉴 강조용) */
  also?: string[];
}

const ALL: Role[] = ["admin", "manager", "executive", "worker"];
const OFFICE: Role[] = ["admin", "manager", "executive"];

/** 왼쪽 메뉴 (PRD 7.0). 새 화면을 만들면 milestone 을 지운다. */
export const NAV_ITEMS: NavItem[] = [
  { key: "home", href: "/", roles: ALL },
  { key: "shop", href: "/shop", roles: ["worker", "admin", "manager"] },
  { key: "orders", href: "/orders", roles: OFFICE, also: ["/sales"] },
  { key: "molds", href: "/molds", roles: ALL },
  { key: "schedule", href: "/schedule", roles: OFFICE },
  { key: "dispatch", href: "/dispatch", roles: ["admin", "manager"] },
  { key: "workLogs", href: "/work-logs", roles: OFFICE },
  { key: "procurement", href: "/procurement", roles: OFFICE },
  { key: "changes", href: "/changes", roles: OFFICE },
  { key: "costs", href: "/costs", roles: OFFICE },
  { key: "monitor", href: "/monitor", roles: ALL },
  { key: "equipment", href: "/equipment", roles: ALL },
  { key: "report", href: "/report", roles: OFFICE, milestone: "M5" },
  { key: "settings", href: "/settings", roles: ["admin", "manager"] },
];

export function navFor(role: Role) {
  return NAV_ITEMS.filter((i) => i.roles.includes(role));
}
