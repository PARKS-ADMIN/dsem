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
  due_buffer_days: number;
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

/* ───────── M1 수주·금형 ───────── */
export type OrderStatus = "in_progress" | "delivered" | "cancelled";
export type MoldStatus =
  | "waiting"
  | "design"
  | "machining"
  | "heat_treat"
  | "assembly"
  | "tryout"
  | "rework"
  | "done"
  | "delivered"
  | "cancelled";
export type DieType = "draw" | "trim_pierce" | "flange_bend" | "restrike" | "progressive" | "transfer" | "other";
export type PartSource = "make" | "buy" | "outsource";
export type PartStatus = "waiting" | "ordered" | "received" | "in_progress" | "done";
export type Signal = "green" | "yellow" | "red";

/** 화면 이름은 messages/ko.json 의 enums.* 에 있다 */
export const ORDER_STATUSES: OrderStatus[] = ["in_progress", "delivered", "cancelled"];
/** 칸반 열 순서 (PRD S30). 취소는 칸반에 안 보인다 */
export const MOLD_STATUSES: MoldStatus[] = [
  "waiting",
  "design",
  "machining",
  "heat_treat",
  "assembly",
  "tryout",
  "rework",
  "done",
  "delivered",
];
export const DIE_TYPES: DieType[] = ["draw", "trim_pierce", "flange_bend", "restrike", "progressive", "transfer", "other"];
export const PART_SOURCES: PartSource[] = ["make", "buy", "outsource"];
export const PART_STATUSES: PartStatus[] = ["waiting", "ordered", "received", "in_progress", "done"];

export interface Partner {
  id: string;
  name: string;
  is_customer: boolean;
  is_supplier: boolean;
  is_outsourcer: boolean;
  biz_no: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  memo: string | null;
  active: boolean;
}

export type TaskStatus = "waiting" | "in_progress" | "paused" | "done" | "cancelled";
export const TASK_STATUSES: TaskStatus[] = ["waiting", "in_progress", "paused", "done", "cancelled"];
export type WorkResult = "done" | "partial" | "defect";

export type PoType = "material" | "standard_part" | "outsourcing";
export type PoStatus = "draft" | "ordered" | "partial" | "received" | "cancelled";
export const PO_TYPES: PoType[] = ["material", "standard_part", "outsourcing"];
export const PO_STATUSES: PoStatus[] = ["draft", "ordered", "partial", "received", "cancelled"];

/** M4 2부 변경이력 */
export type ChangeType = "eo" | "customer_request" | "defect" | "tryout_issue" | "other";
export type ChangeStatus = "open" | "in_progress" | "done";
export type ChangeRequester = "customer" | "internal";
export const CHANGE_TYPES: ChangeType[] = ["eo", "customer_request", "defect", "tryout_issue", "other"];
export const CHANGE_STATUSES: ChangeStatus[] = ["open", "in_progress", "done"];
export const CHANGE_REQUESTERS: ChangeRequester[] = ["customer", "internal"];
