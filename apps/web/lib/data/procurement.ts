import "server-only";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { PartStatus, PoStatus, PoType, TaskStatus } from "@/lib/types";

/*
 * 공급조달 S52·S53 데이터. 발주는 작업자가 못 본다(RLS) — 로그인 사용자 권한으로 읽는다.
 */

export interface PoListFilters {
  tab: "material" | "outsourcing";
  open: boolean; // 입고 안 끝난 것만 (기본)
  q?: string;
  moldId?: string;
}

export interface PoRow {
  id: string;
  po_no: string;
  type: PoType;
  supplier: string;
  moldId: string | null;
  moldNo: string | null;
  itemCount: number;
  supply_amount: number;
  vat_amount: number;
  order_date: string;
  due_date: string | null;
  status: PoStatus;
}

const LIST_COLS =
  "id,po_no,type,supply_amount,vat_amount,order_date,due_date,status,mold_id," +
  "supplier:partners(name),mold:molds(mold_no),items:purchase_order_items(count)";

type ListRaw = {
  id: string;
  po_no: string;
  type: PoType;
  supply_amount: number;
  vat_amount: number;
  order_date: string;
  due_date: string | null;
  status: PoStatus;
  mold_id: string | null;
  supplier: { name: string } | null;
  mold: { mold_no: string } | null;
  items: { count: number }[];
};

export async function listPurchaseOrders(companyId: string, f: PoListFilters): Promise<PoRow[]> {
  const supabase = await createClient();
  let q = supabase.from("purchase_orders").select(LIST_COLS).eq("company_id", companyId);
  if (!f.moldId) q = f.tab === "outsourcing" ? q.eq("type", "outsourcing") : q.in("type", ["material", "standard_part"]);
  if (f.moldId) q = q.eq("mold_id", f.moldId);
  if (f.open) q = q.in("status", ["draft", "ordered", "partial"]);
  const { data } = await q.order("due_date", { ascending: true, nullsFirst: false }).order("po_no", { ascending: false }).limit(500);
  let rows = ((data ?? []) as unknown as ListRaw[]).map((r) => ({
    id: r.id,
    po_no: r.po_no,
    type: r.type,
    supplier: r.supplier?.name ?? "",
    moldId: r.mold_id,
    moldNo: r.mold?.mold_no ?? null,
    itemCount: r.items?.[0]?.count ?? 0,
    supply_amount: Number(r.supply_amount),
    vat_amount: Number(r.vat_amount),
    order_date: r.order_date,
    due_date: r.due_date,
    status: r.status,
  }));
  if (f.q) {
    const k = f.q.trim().toLowerCase();
    rows = rows.filter((r) => [r.po_no, r.supplier, r.moldNo ?? ""].some((s) => s.toLowerCase().includes(k)));
  }
  return rows;
}

export interface PoItem {
  id: string;
  sort: number;
  part_id: string | null;
  task_id: string | null;
  linkLabel: string | null;
  description: string;
  spec: string | null;
  qty: number;
  unit_price: number;
  amount: number;
  received_qty: number;
  received_on: string | null;
}

export interface PoDetail {
  id: string;
  po_no: string;
  type: PoType;
  supplier_id: string;
  supplier: { name: string; biz_no: string | null; contact_name: string | null; phone: string | null; email: string | null };
  mold_id: string | null;
  moldNo: string | null;
  moldName: string | null;
  order_date: string;
  due_date: string | null;
  status: PoStatus;
  supply_amount: number;
  vat_amount: number;
  confirmed_at: string | null;
  memo: string | null;
  items: PoItem[];
}

export async function getPurchaseOrder(companyId: string, id: string): Promise<PoDetail | null> {
  const supabase = await createClient();
  const { data: po } = await supabase
    .from("purchase_orders")
    .select(
      "id,po_no,type,supplier_id,mold_id,order_date,due_date,status,supply_amount,vat_amount,confirmed_at,memo," +
        "supplier:partners(name,biz_no,contact_name,phone,email),mold:molds(mold_no,name)",
    )
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (!po) return null;
  const p = po as unknown as Omit<PoDetail, "items" | "moldNo" | "moldName"> & { mold: { mold_no: string; name: string } | null };
  const { data: items } = await supabase
    .from("purchase_order_items")
    .select("id,sort,part_id,task_id,description,spec,qty,unit_price,amount,received_qty,received_on,part:mold_parts(part_no,name),task:mold_tasks(process:processes(name))")
    .eq("po_id", id)
    .eq("company_id", companyId)
    .order("sort");
  type ItemRaw = Omit<PoItem, "linkLabel"> & { part: { part_no: string | null; name: string } | null; task: { process: { name: string } | null } | null };
  return {
    ...p,
    supply_amount: Number(p.supply_amount),
    vat_amount: Number(p.vat_amount),
    moldNo: p.mold?.mold_no ?? null,
    moldName: p.mold?.name ?? null,
    items: ((items ?? []) as unknown as ItemRaw[]).map(({ part, task, ...i }) => ({
      ...i,
      qty: Number(i.qty),
      unit_price: Number(i.unit_price),
      amount: Number(i.amount),
      received_qty: Number(i.received_qty),
      linkLabel: part ? [part.part_no, part.name].filter(Boolean).join(" ") : task?.process?.name ?? null,
    })),
  };
}

/** 발주 화면 고르기 목록: 공급·외주 거래처, 진행 중 금형 */
export async function getPoFormOptions(companyId: string) {
  const supabase = await createClient();
  const [{ data: partners }, { data: molds }] = await Promise.all([
    supabase.from("partners").select("id,name,is_supplier,is_outsourcer").eq("company_id", companyId).eq("active", true).order("name"),
    supabase
      .from("molds")
      .select("id,mold_no,name")
      .eq("company_id", companyId)
      .not("status", "in", "(delivered,cancelled)")
      .order("mold_no", { ascending: false })
      .limit(500),
  ]);
  return {
    suppliers: (partners ?? []).map((p) => ({ id: p.id as string, name: p.name as string, supplier: !!p.is_supplier, outsourcer: !!p.is_outsourcer })),
    molds: (molds ?? []).map((m) => ({ id: m.id as string, label: `${m.mold_no} ${m.name}` })),
  };
}

export interface LinkOption {
  id: string;
  label: string;
  qty: number;
  spec: string | null;
  status: PartStatus | TaskStatus;
}

/** 금형의 부품·공정 (품목 연결용) */
export async function getMoldLinkOptions(companyId: string, moldId: string): Promise<{ parts: LinkOption[]; tasks: LinkOption[] }> {
  const supabase = await createClient();
  const [{ data: parts }, { data: tasks }] = await Promise.all([
    supabase.from("mold_parts").select("id,part_no,name,material,spec,qty,status").eq("company_id", companyId).eq("mold_id", moldId).order("sort"),
    supabase.from("mold_tasks").select("id,seq,status,process:processes(name)").eq("company_id", companyId).eq("mold_id", moldId).order("seq"),
  ]);
  return {
    parts: (parts ?? []).map((p) => ({
      id: p.id as string,
      label: [p.part_no, p.name].filter(Boolean).join(" "),
      qty: Number(p.qty),
      spec: [p.material, p.spec].filter(Boolean).join(" / ") || null,
      status: p.status as PartStatus,
    })),
    tasks: (tasks ?? [])
      .filter((x) => x.status !== "cancelled")
      .map((x) => ({
        id: x.id as string,
        label: `${x.seq}. ${(x.process as unknown as { name: string } | null)?.name ?? ""}`,
        qty: 1,
        spec: null,
        status: x.status as TaskStatus,
      })),
  };
}

/** 납기 지난 발주 알림 (관리자·사무에게 발주마다 한 번) — 화면을 열 때 부른다 */
export async function notifyOverduePurchaseOrders(companyId: string): Promise<void> {
  const db = createAdminClient();
  await db.rpc("notify_overdue_purchase_orders", { p_company_id: companyId });
}

/** 납기 지난 미입고 발주 수 (홈 카드) */
export async function countOverduePurchaseOrders(companyId: string, today: string): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("purchase_orders")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .in("status", ["ordered", "partial"])
    .lt("due_date", today);
  return count ?? 0;
}
