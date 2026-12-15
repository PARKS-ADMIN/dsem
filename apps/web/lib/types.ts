/**
 * DB 타입 (M0). 나중에 `supabase gen types typescript` 로 생성한 파일로 바꾼다.
 */
export type Role = "admin" | "manager" | "executive" | "worker";
export type MemberStatus = "pending" | "active" | "rejected" | "disabled";
export type EquipmentType =
  | "mct"
  | "cnc_lathe"
  | "wire_edm"
  | "sinker_edm"
  | "grinder"
  | "laser"
  | "press_tryout"
  | "drill"
  | "other";

export const ROLES: Role[] = ["admin", "manager", "executive", "worker"];

export const EQUIPMENT_TYPES: { value: EquipmentType; label: string; prefix: string }[] = [
  { value: "mct", label: "MCT", prefix: "MCT" },
  { value: "cnc_lathe", label: "CNC 선반", prefix: "LTH" },
  { value: "wire_edm", label: "와이어컷", prefix: "WIRE" },
  { value: "sinker_edm", label: "방전기", prefix: "EDM" },
  { value: "grinder", label: "연삭기", prefix: "GRD" },
  { value: "laser", label: "레이저", prefix: "LSR" },
  { value: "press_tryout", label: "T/O 프레스", prefix: "TOP" },
  { value: "drill", label: "드릴", prefix: "DRL" },
  { value: "other", label: "기타", prefix: "ETC" },
];

export interface Company {
  id: string;
  name: string;
  biz_no: string | null;
  mold_no_prefix: string;
  work_start: string;
  work_end: string;
  lunch_start: string;
  lunch_end: string;
  work_days: number[];
  target_cost_ratio: number;
  onboarding_done: boolean;
}

export interface Membership {
  id: string;
  company_id: string;
  role: Role;
  status: MemberStatus;
  company: { id: string; name: string; onboarding_done: boolean } | null;
}

export interface Profile {
  id: string;
  name: string;
  email: string | null;
  last_company_id: string | null;
}

export interface Equipment {
  id: string;
  company_id: string;
  code: string;
  name: string;
  type: EquipmentType;
  active: boolean;
  sort: number;
}

export interface Worker {
  id: string;
  company_id: string;
  name: string;
  employee_no: string | null;
  user_id: string | null;
  active: boolean;
  sort: number;
}

/** 서버 액션 공통 결과 */
export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
  /** 성공 후 화면에 보여줄 값 (예: 초대코드) */
  value?: string;
}
