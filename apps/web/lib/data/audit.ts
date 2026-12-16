import "server-only";
import { getNames } from "@/lib/data/molds";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

/*
 * S62 변경 기록(감사로그). 트리거가 쓴 audit_logs 를 사람이 읽을 수 있게 바꾼다:
 * 누가(이름), 무엇을(금형 DS-2612-003), 어느 칸(납기), 이전 → 이후 (12/20 → 12/24).
 * 연결 칸(uuid)은 이름으로, 상태 값은 한국어로 바꾼다.
 */

/** 걸러 볼 수 있는 대상 (화면 선택 상자 순서) */
export const AUDIT_TABLES = [
  "molds",
  "orders",
  "mold_tasks",
  "mold_parts",
  "work_logs",
  "purchase_orders",
  "change_records",
  "cost_adjustments",
  "sales",
  "payments",
  "payment_allocations",
  "partners",
  "equipment",
  "workers",
  "processes",
  "labor_rates",
  "memberships",
  "companies",
] as const;

export interface AuditFilters {
  from?: string;
  to?: string;
  userId?: string;
  table?: string;
  row?: string;
}

export interface AuditChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  who: string;
  action: "insert" | "update" | "delete";
  table: string;
  tableLabel: string;
  target: string;
  href: string | null;
  changes: AuditChange[];
}

type Json = unknown;
type Row = Record<string, Json>;

/** 대상 이름: 표마다 무엇을 보여 줄지 */
const TARGET: Record<string, { cols: string; label: (r: Row) => string; href?: (r: Row) => string }> = {
  molds: { cols: "id,mold_no,name", label: (r) => `${r.mold_no}`, href: (r) => `/molds/${r.id}` },
  orders: { cols: "id,order_no,part_name", label: (r) => `${r.order_no}`, href: (r) => `/orders/${r.id}` },
  purchase_orders: { cols: "id,po_no", label: (r) => `${r.po_no}`, href: (r) => `/procurement/${r.id}` },
  change_records: { cols: "id,change_no,title", label: (r) => `${r.change_no}`, href: (r) => `/changes/${r.id}` },
  mold_tasks: {
    cols: "id,seq,mold_id,mold:molds(mold_no),process:processes(name)",
    label: (r) => `${(r.mold as Row | null)?.mold_no ?? ""} ${r.seq}. ${(r.process as Row | null)?.name ?? ""}`.trim(),
    href: (r) => `/molds/${r.mold_id}?tab=process`,
  },
  mold_parts: {
    cols: "id,name,mold_id,mold:molds(mold_no)",
    label: (r) => `${(r.mold as Row | null)?.mold_no ?? ""} ${r.name}`.trim(),
    href: (r) => `/molds/${r.mold_id}?tab=parts`,
  },
  work_logs: {
    cols: "id,mold_id,started_at,mold:molds(mold_no),worker:workers(name)",
    label: (r) => `${(r.mold as Row | null)?.mold_no ?? ""} · ${(r.worker as Row | null)?.name ?? ""}`,
    href: (r) => `/molds/${r.mold_id}?tab=work`,
  },
  partners: { cols: "id,name", label: (r) => `${r.name}` },
  equipment: { cols: "id,code,name", label: (r) => `${r.code} ${r.name}`, href: (r) => `/equipment/${r.id}` },
  workers: { cols: "id,name", label: (r) => `${r.name}` },
  processes: { cols: "id,name", label: (r) => `${r.name}` },
  companies: { cols: "id,name", label: (r) => `${r.name}` },
};

/** 지워진 데이터는 기록에 남은 값으로 이름을 만든다 */
function snapshotLabel(row: Row | null): string {
  if (!row) return "";
  for (const k of ["mold_no", "order_no", "po_no", "change_no", "name", "description", "title"]) if (typeof row[k] === "string") return row[k] as string;
  return "";
}

/** 연결 칸 → 어느 표에서 이름을 찾는지 */
const REFS: Record<string, { table: string; col: string }> = {
  mold_id: { table: "molds", col: "mold_no" },
  order_id: { table: "orders", col: "order_no" },
  customer_id: { table: "partners", col: "name" },
  supplier_id: { table: "partners", col: "name" },
  process_id: { table: "processes", col: "name" },
  default_process_id: { table: "processes", col: "name" },
  equipment_id: { table: "equipment", col: "name" },
  worker_id: { table: "workers", col: "name" },
  assignee_worker_id: { table: "workers", col: "name" },
  defect_type_id: { table: "defect_types", col: "name" },
  reason_id: { table: "downtime_reasons", col: "name" },
  part_id: { table: "mold_parts", col: "name" },
  change_record_id: { table: "change_records", col: "change_no" },
  cloned_from_mold_id: { table: "molds", col: "mold_no" },
};
const USER_FIELDS = new Set(["manager_user_id", "assignee_user_id", "confirmed_by", "approved_by", "created_by", "user_id"]);

/** 상태·유형 값 → 한국어 (표마다 다름) */
const ENUMS: Record<string, Record<string, string>> = {
  molds: { status: "moldStatus", die_type: "dieType" },
  orders: { status: "orderStatus" },
  mold_tasks: { status: "taskStatus" },
  mold_parts: { status: "partStatus", source: "partSource" },
  purchase_orders: { status: "poStatus", type: "poType" },
  change_records: { status: "changeStatus", type: "changeType", requester: "changeRequester" },
  equipment: { type: "equipmentType" },
  memberships: { role: "_roles" },
  cost_adjustments: { category: "_costcat" },
  sales: { status: "_salesstatus" },
  payments: { method: "_paymethod" },
  labor_rates: { target_type: "_ratekind" },
};

const HIDDEN = new Set(["id", "company_id", "created_at", "updated_at", "created_by"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function kst(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16);
}

export function fieldLabel(field: string): string {
  const v = t(`audit.fields.${field}`);
  return v === `audit.fields.${field}` ? field : v;
}

export async function listAudit(companyId: string, f: AuditFilters): Promise<AuditEntry[]> {
  const supabase = await createClient();
  let q = supabase.from("audit_logs").select("id,at,user_id,table_name,row_id,action,changed_fields").eq("company_id", companyId);
  if (f.table) q = q.eq("table_name", f.table);
  if (f.row) q = q.eq("row_id", f.row);
  if (f.userId) q = q.eq("user_id", f.userId);
  if (f.from) q = q.gte("at", `${f.from}T00:00:00+09:00`);
  if (f.to) q = q.lte("at", `${f.to}T23:59:59.999+09:00`);
  const { data } = await q.order("at", { ascending: false }).order("id", { ascending: false }).limit(300);
  const logs = (data ?? []) as { id: number; at: string; user_id: string | null; table_name: string; row_id: string | null; action: AuditEntry["action"]; changed_fields: Row }[];

  // 1) 대상 이름
  const byTable = new Map<string, Set<string>>();
  for (const l of logs) if (l.row_id && TARGET[l.table_name]) (byTable.get(l.table_name) ?? byTable.set(l.table_name, new Set()).get(l.table_name)!).add(l.row_id);
  const targets = new Map<string, { label: string; href: string | null }>();
  await Promise.all(
    [...byTable.entries()].map(async ([table, ids]) => {
      const spec = TARGET[table];
      const { data: rows } = await supabase.from(table).select(spec.cols).in("id", [...ids]);
      for (const r of (rows ?? []) as unknown as Row[]) targets.set(`${table}:${r.id}`, { label: spec.label(r), href: spec.href?.(r) ?? null });
    }),
  );

  // 2) 바뀐 값 속 연결(uuid) 이름
  const refIds = new Map<string, Set<string>>();
  const userIds: string[] = logs.map((l) => l.user_id ?? "");
  for (const l of logs) {
    if (l.action !== "update") continue;
    for (const [k, pair] of Object.entries(l.changed_fields ?? {})) {
      for (const v of Array.isArray(pair) ? pair : []) {
        if (typeof v !== "string" || !UUID.test(v)) continue;
        if (USER_FIELDS.has(k)) userIds.push(v);
        else if (REFS[k]) (refIds.get(REFS[k].table) ?? refIds.set(REFS[k].table, new Set()).get(REFS[k].table)!).add(v);
      }
    }
  }
  const refNames = new Map<string, string>();
  await Promise.all(
    [...refIds.entries()].map(async ([table, ids]) => {
      const col = Object.values(REFS).find((r) => r.table === table)!.col;
      const { data: rows } = await supabase.from(table).select(`id,${col}`).in("id", [...ids]);
      for (const r of (rows ?? []) as unknown as Row[]) refNames.set(r.id as string, String(r[col] ?? ""));
    }),
  );
  const users = await getNames(userIds);

  const show = (table: string, field: string, v: Json): string => {
    if (v === null || v === undefined || v === "") return "–";
    if (typeof v === "boolean") return v ? t("common.yes") : t("common.no");
    if (typeof v === "string") {
      if (UUID.test(v)) return (USER_FIELDS.has(field) ? users.get(v) : refNames.get(v)) || t("audit.deletedRef");
      const en = ENUMS[table]?.[field];
      if (en) {
        const path = en === "_roles" ? `roles.${v}` : en === "_costcat" ? `costs.cat.${v}` : en === "_ratekind" ? `costs.rateKinds.${v}` : en === "_salesstatus" ? `sales.status.${v}` : en === "_paymethod" ? `sales.methods.${v}` : `enums.${en}.${v}`;
        const s = t(path);
        if (s !== path) return s;
      }
      if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return kst(v);
      return v.length > 80 ? `${v.slice(0, 80)}…` : v;
    }
    if (typeof v === "number") return v.toLocaleString("ko-KR");
    const s = JSON.stringify(v);
    return s.length > 80 ? `${s.slice(0, 80)}…` : s;
  };

  return logs.map((l) => {
    const tg = l.row_id ? targets.get(`${l.table_name}:${l.row_id}`) : undefined;
    const changes: AuditChange[] =
      l.action === "update"
        ? Object.entries(l.changed_fields ?? {})
            .filter(([k]) => !HIDDEN.has(k))
            .map(([k, pair]) => {
              const [a, b] = Array.isArray(pair) ? pair : [null, pair];
              return { field: k, label: fieldLabel(k), before: show(l.table_name, k, a), after: show(l.table_name, k, b) };
            })
        : [];
    const tl = t(`audit.tables.${l.table_name}`);
    return {
      id: l.id,
      at: l.at,
      who: l.user_id ? users.get(l.user_id) || t("common.noName") : t("audit.system"),
      action: l.action,
      table: l.table_name,
      tableLabel: tl === `audit.tables.${l.table_name}` ? l.table_name : tl,
      target: tg?.label || snapshotLabel(l.changed_fields) || "",
      href: tg?.href ?? null,
      changes,
    };
  });
}
