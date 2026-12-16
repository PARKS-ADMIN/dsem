import "server-only";
import { addDays } from "@mes/core";
import { cleanQuery } from "@/lib/data/orders";
import type { MoldListFilters } from "@/lib/filters";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/i18n";
import type { DieType, MoldStatus, PartSource, PartStatus, Role, Signal } from "@/lib/types";

function one<T>(x: T | T[] | null | undefined): T | null {
  if (Array.isArray(x)) return x[0] ?? null;
  return x ?? null;
}

const canSeeMoney = (role: Role) => role !== "worker";

export interface MoldRow {
  id: string;
  mold_no: string;
  op_no: string | null;
  die_type: DieType;
  name: string;
  due_date: string | null;
  expected_finish: string | null;
  status: MoldStatus;
  progress_pct: number;
  signal: Signal | null;
  manager_user_id: string | null;
  managerName: string | null;
  order: { id: string; order_no: string; project_name: string | null; customer: string | null } | null;
}

/** 사람 이름 (같은 회사 동료는 profiles 를 읽을 수 있다) */
export async function getNames(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (uniq.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id,name,email").in("id", uniq);
  return new Map((data ?? []).map((p) => [p.id as string, (p.name as string) || (p.email as string) || ""]));
}

/** S30 금형 목록 */
export async function listMolds(companyId: string, f: MoldListFilters, today: string): Promise<MoldRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("molds")
    .select(
      "id,mold_no,op_no,die_type,name,due_date,expected_finish,status,progress_pct,signal,manager_user_id," +
        "order:orders(id,order_no,project_name,customer:partners(name))",
    )
    .eq("company_id", companyId);

  if (f.status) q = q.eq("status", f.status);
  else if (!f.cancelled) q = q.neq("status", "cancelled");
  if (f.late) q = q.eq("signal", "red");
  if (f.signal) q = q.eq("signal", f.signal);
  if (f.dueFrom) q = q.gte("due_date", f.dueFrom);
  if (f.dueTo) q = q.lte("due_date", f.dueTo);
  if (f.soon) q = q.gte("due_date", today).lte("due_date", addDays(today, 3)).not("status", "in", "(done,delivered,cancelled)");
  const text = cleanQuery(f.q);
  if (text) q = q.or(`mold_no.ilike.*${text}*,name.ilike.*${text}*,op_no.ilike.*${text}*`);
  if (f.customer) {
    const { data: orders } = await supabase.from("orders").select("id").eq("company_id", companyId).eq("customer_id", f.customer);
    const ids = (orders ?? []).map((o) => o.id as string);
    if (ids.length === 0) return [];
    q = q.in("order_id", ids);
  }

  const { data } = await q.order("due_date", { nullsFirst: false }).order("mold_no").limit(1000);
  const rows = (data ?? []) as unknown as (Omit<MoldRow, "order" | "managerName"> & {
    order: { id: string; order_no: string; project_name: string | null; customer: { name: string } | { name: string }[] | null } | null;
  })[];
  const names = await getNames(rows.map((r) => r.manager_user_id ?? ""));
  return rows.map((r) => {
    const o = one(r.order);
    return {
      ...r,
      progress_pct: Number(r.progress_pct),
      managerName: r.manager_user_id ? (names.get(r.manager_user_id) ?? null) : null,
      order: o ? { id: o.id, order_no: o.order_no, project_name: o.project_name, customer: one(o.customer)?.name ?? null } : null,
    };
  });
}

export interface MoldDetail extends MoldRow {
  order_id: string;
  size_text: string | null;
  weight_kg: number | null;
  material: string | null;
  planned_start: string | null;
  delivered_on: string | null;
  cloned_from: string | null;
  clonedFromNo: string | null;
  memo: string | null;
  finance: { contract_amount: number; target_cost: number | null } | null;
  orderInfo: { part_no: string | null; part_name: string; due_date: string } | null;
}

/** S31 금형 상세. 작업자는 금액(finance)을 받지 않는다 */
export async function getMold(companyId: string, id: string, role: Role): Promise<MoldDetail | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("molds")
    .select(
      "id,order_id,mold_no,op_no,die_type,name,size_text,weight_kg,material,manager_user_id,planned_start,due_date,delivered_on," +
        "status,progress_pct,expected_finish,signal,cloned_from,memo," +
        "order:orders(id,order_no,project_name,part_no,part_name,due_date,customer:partners(name))",
    )
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const m = data as unknown as Record<string, unknown>;
  const o = one(m.order as Record<string, unknown> | null) as Record<string, unknown> | null;

  let finance: MoldDetail["finance"] = null;
  if (canSeeMoney(role)) {
    const { data: f } = await supabase.from("mold_finance").select("contract_amount,target_cost").eq("mold_id", id).maybeSingle();
    if (f) finance = { contract_amount: Number(f.contract_amount), target_cost: f.target_cost === null ? null : Number(f.target_cost) };
  }
  let clonedFromNo: string | null = null;
  if (m.cloned_from) {
    const { data: src } = await supabase.from("molds").select("mold_no").eq("id", m.cloned_from as string).maybeSingle();
    clonedFromNo = (src?.mold_no as string | undefined) ?? null;
  }
  const names = await getNames([(m.manager_user_id as string) ?? ""]);

  return {
    id: m.id as string,
    order_id: m.order_id as string,
    mold_no: m.mold_no as string,
    op_no: m.op_no as string | null,
    die_type: m.die_type as DieType,
    name: m.name as string,
    size_text: m.size_text as string | null,
    weight_kg: m.weight_kg === null ? null : Number(m.weight_kg),
    material: m.material as string | null,
    manager_user_id: m.manager_user_id as string | null,
    managerName: m.manager_user_id ? (names.get(m.manager_user_id as string) ?? null) : null,
    planned_start: m.planned_start as string | null,
    due_date: m.due_date as string | null,
    delivered_on: m.delivered_on as string | null,
    status: m.status as MoldStatus,
    progress_pct: Number(m.progress_pct),
    expected_finish: m.expected_finish as string | null,
    signal: m.signal as Signal | null,
    cloned_from: m.cloned_from as string | null,
    clonedFromNo,
    memo: m.memo as string | null,
    finance,
    order: o
      ? {
          id: o.id as string,
          order_no: o.order_no as string,
          project_name: o.project_name as string | null,
          customer: one(o.customer as { name: string } | null)?.name ?? null,
        }
      : null,
    orderInfo: o ? { part_no: o.part_no as string | null, part_name: o.part_name as string, due_date: o.due_date as string } : null,
  };
}

export interface PartRow {
  id: string;
  part_no: string | null;
  name: string;
  material: string | null;
  spec: string | null;
  qty: number;
  source: PartSource;
  status: PartStatus;
}

export async function getParts(moldId: string): Promise<PartRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("mold_parts")
    .select("id,part_no,name,material,spec,qty,source,status")
    .eq("mold_id", moldId)
    .order("sort")
    .order("created_at");
  return (data ?? []).map((p) => ({ ...(p as unknown as PartRow), qty: Number(p.qty) }));
}

export interface DocumentRow {
  id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  revision: number;
  superseded_by: string | null;
  note: string | null;
  uploaded_by: string | null;
  uploaderName: string | null;
  created_at: string;
}

/** 도면·문서: 최신 리비전마다 이전 리비전 목록을 붙여서 돌려준다 */
export async function getDocuments(moldId: string): Promise<(DocumentRow & { history: DocumentRow[] })[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("documents")
    .select("id,file_name,mime_type,size_bytes,revision,superseded_by,note,uploaded_by,created_at")
    .eq("mold_id", moldId)
    .order("created_at", { ascending: false });
  const rows = (data ?? []).map((d) => ({ ...(d as unknown as DocumentRow), size_bytes: Number(d.size_bytes) }));
  const names = await getNames(rows.map((r) => r.uploaded_by ?? ""));
  const withNames = rows.map((r) => ({ ...r, uploaderName: r.uploaded_by ? (names.get(r.uploaded_by) ?? null) : null }));
  const byId = new Map(withNames.map((r) => [r.id, r]));
  // superseded_by 를 거꾸로 따라가 이전 리비전을 모은다
  const prevOf = new Map<string, DocumentRow>();
  for (const r of withNames) if (r.superseded_by) prevOf.set(r.superseded_by, r);
  return withNames
    .filter((r) => !r.superseded_by)
    .map((r) => {
      const history: DocumentRow[] = [];
      let cur = prevOf.get(r.id);
      while (cur && history.length < 100) {
        history.push(cur);
        cur = prevOf.get(cur.id);
      }
      return { ...byId.get(r.id)!, history };
    });
}

/** 담당자 고르기: 회사의 활성 사용자 (관리자·사무만 이 목록을 읽을 수 있다) */
export async function getMemberOptions(companyId: string): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("memberships").select("user_id").eq("company_id", companyId).eq("status", "active");
  const ids = (data ?? []).map((r) => r.user_id as string);
  const names = await getNames(ids);
  return ids.map((id) => ({ id, name: names.get(id) || t("common.noName") })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/** 금형별 부품·문서 개수 (탭 옆 숫자) */
export async function getMoldCounts(moldId: string): Promise<{ parts: number; docs: number }> {
  const supabase = await createClient();
  const [p, d] = await Promise.all([
    supabase.from("mold_parts").select("id", { count: "exact", head: true }).eq("mold_id", moldId),
    supabase.from("documents").select("id", { count: "exact", head: true }).eq("mold_id", moldId).is("superseded_by", null),
  ]);
  return { parts: p.count ?? 0, docs: d.count ?? 0 };
}
