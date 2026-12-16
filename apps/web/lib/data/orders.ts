import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DieType, MoldStatus, OrderStatus, Signal } from "@/lib/types";

export interface OrderListFilters {
  status?: OrderStatus | "all";
  customer?: string;
  q?: string;
  from?: string;
  to?: string;
}

export interface OrderRow {
  id: string;
  order_no: string;
  order_date: string;
  project_name: string | null;
  part_no: string | null;
  part_name: string;
  due_date: string;
  amount: number;
  status: OrderStatus;
  customer: { id: string; name: string } | null;
  moldCount: number;
  progress: number;
}

type MoldMini = { id: string; status: MoldStatus; progress_pct: number };

/** 검색어에서 PostgREST 필터 문법을 깨는 글자를 뺀다 */
export function cleanQuery(q: string | undefined): string {
  return (q ?? "").replace(/[,()*%\\]/g, " ").trim().slice(0, 50);
}

function one<T>(x: T | T[] | null | undefined): T | null {
  if (Array.isArray(x)) return x[0] ?? null;
  return x ?? null;
}

/** 진행 중 금형(취소 제외)의 평균 진척률 */
function avgProgress(molds: MoldMini[]): number {
  const live = molds.filter((m) => m.status !== "cancelled");
  if (live.length === 0) return 0;
  return Math.round((live.reduce((s, m) => s + Number(m.progress_pct), 0) / live.length) * 10) / 10;
}

/** S20 수주 목록 */
export async function listOrders(companyId: string, f: OrderListFilters): Promise<OrderRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("orders")
    .select("id,order_no,order_date,project_name,part_no,part_name,due_date,amount,status,customer:partners(id,name),molds(id,status,progress_pct)")
    .eq("company_id", companyId);
  const status = f.status ?? "in_progress";
  if (status !== "all") q = q.eq("status", status);
  if (f.customer) q = q.eq("customer_id", f.customer);
  if (f.from) q = q.gte("order_date", f.from);
  if (f.to) q = q.lte("order_date", f.to);
  const text = cleanQuery(f.q);
  if (text) q = q.or(`order_no.ilike.*${text}*,part_no.ilike.*${text}*,part_name.ilike.*${text}*,project_name.ilike.*${text}*`);
  const { data } = await q.order("due_date").order("order_no").limit(500);
  return (data ?? []).map((o) => {
    const molds = (o.molds ?? []) as unknown as MoldMini[];
    return {
      id: o.id as string,
      order_no: o.order_no as string,
      order_date: o.order_date as string,
      project_name: o.project_name as string | null,
      part_no: o.part_no as string | null,
      part_name: o.part_name as string,
      due_date: o.due_date as string,
      amount: Number(o.amount),
      status: o.status as OrderStatus,
      customer: one(o.customer as unknown as { id: string; name: string }),
      moldCount: molds.filter((m) => m.status !== "cancelled").length,
      progress: avgProgress(molds),
    };
  });
}

export interface OrderMold {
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
  amount: number;
}

export interface OrderDetail {
  id: string;
  order_no: string;
  order_date: string;
  project_name: string | null;
  part_no: string | null;
  part_name: string;
  due_date: string;
  amount: number;
  status: OrderStatus;
  memo: string | null;
  customer: { id: string; name: string } | null;
  molds: OrderMold[];
  progress: number;
}

/** S22 수주 상세 · S21 수정 */
export async function getOrder(companyId: string, id: string): Promise<OrderDetail | null> {
  const supabase = await createClient();
  const { data: o } = await supabase
    .from("orders")
    .select(
      "id,order_no,order_date,project_name,part_no,part_name,due_date,amount,status,memo,customer:partners(id,name)," +
        "molds(id,mold_no,op_no,die_type,name,due_date,expected_finish,status,progress_pct,signal,mold_finance(contract_amount))",
    )
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (!o) return null;
  const row = o as unknown as Record<string, unknown>;
  type RawMold = Omit<OrderMold, "amount"> & { mold_finance: { contract_amount: number } | { contract_amount: number }[] | null };
  const molds = ((row.molds ?? []) as RawMold[])
    .map(({ mold_finance, ...m }) => ({ ...m, progress_pct: Number(m.progress_pct), amount: Number(one(mold_finance)?.contract_amount ?? 0) }))
    .sort((a, b) => (a.op_no ?? "").localeCompare(b.op_no ?? "", "ko", { numeric: true }) || a.mold_no.localeCompare(b.mold_no));
  return {
    id: row.id as string,
    order_no: row.order_no as string,
    order_date: row.order_date as string,
    project_name: row.project_name as string | null,
    part_no: row.part_no as string | null,
    part_name: row.part_name as string,
    due_date: row.due_date as string,
    amount: Number(row.amount),
    status: row.status as OrderStatus,
    memo: row.memo as string | null,
    customer: one(row.customer as { id: string; name: string } | null),
    molds,
    progress: avgProgress(molds),
  };
}

/** 금형 등록·복제 화면의 수주 선택 목록 (진행 중만) */
export async function getOrderOptions(companyId: string): Promise<{ id: string; label: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select("id,order_no,part_name,customer:partners(name)")
    .eq("company_id", companyId)
    .eq("status", "in_progress")
    .order("order_no", { ascending: false })
    .limit(300);
  return (data ?? []).map((o) => ({
    id: o.id as string,
    label: `${o.order_no} · ${one(o.customer as unknown as { name: string })?.name ?? ""} · ${o.part_name}`,
  }));
}

export interface OrderChange {
  id: string;
  change_no: string;
  title: string;
  moldNo: string;
  billable: boolean;
  bill_amount: number;
  billed: boolean;
}

/** S22 '변경·청구 대상': 이 수주 금형들의 변경이력 (청구 여부·금액) */
export async function getOrderChanges(companyId: string, moldIds: string[]): Promise<OrderChange[]> {
  if (moldIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("change_records")
    .select("id,change_no,title,billable,bill_amount,billed,mold:molds(mold_no)")
    .eq("company_id", companyId)
    .in("mold_id", moldIds)
    .order("requested_on", { ascending: false })
    .limit(200);
  return ((data ?? []) as unknown as { id: string; change_no: string; title: string; billable: boolean; bill_amount: number | null; billed: boolean; mold: { mold_no: string } | null }[]).map(
    (c) => ({ id: c.id, change_no: c.change_no, title: c.title, moldNo: c.mold?.mold_no ?? "", billable: c.billable, bill_amount: Number(c.bill_amount ?? 0), billed: c.billed }),
  );
}
