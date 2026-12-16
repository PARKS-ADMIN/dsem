import "server-only";
import { saleOutstanding, salesByOrder, type OrderSalesSummary, type SaleLine } from "@mes/core";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/lib/types";

/*
 * 매출·수금 S23~S25 데이터. 미수금·수주잔고는 저장하지 않고 매출·수금 배분으로 계산한다 (PRD 10.8, D-057).
 * 작업자는 못 본다 — sales·payments 가 RLS 로 막혀 있다.
 */

export type PaymentMethod = "transfer" | "bill" | "e_bill" | "card" | "cash";
export const PAYMENT_METHODS: PaymentMethod[] = ["transfer", "bill", "e_bill", "card", "cash"];

export interface SaleRow extends SaleLine {
  orderNo: string;
  partName: string;
  customerName: string;
  moldNo: string | null;
  memo: string | null;
  outstanding: number;
}

type SaleRaw = {
  id: string;
  order_id: string;
  sales_date: string;
  supply_amount: number;
  vat_amount: number;
  status: "normal" | "cancelled";
  memo: string | null;
  order: { order_no: string; part_name: string; customer_id: string; customer: { name: string } | null } | null;
  mold: { mold_no: string } | null;
  allocs: { amount: number }[];
};

const SALE_COLS =
  "id,order_id,sales_date,supply_amount,vat_amount,status,memo," +
  "order:orders(order_no,part_name,customer_id,customer:partners(name)),mold:molds(mold_no),allocs:payment_allocations(amount)";

function toRow(r: SaleRaw): SaleRow {
  const line: SaleLine = {
    id: r.id,
    orderId: r.order_id,
    customerId: r.order?.customer_id ?? "",
    salesDate: r.sales_date,
    supply: Number(r.supply_amount),
    vat: Number(r.vat_amount),
    status: r.status,
    allocated: (r.allocs ?? []).reduce((s, a) => s + Number(a.amount), 0),
  };
  return {
    ...line,
    orderNo: r.order?.order_no ?? "",
    partName: r.order?.part_name ?? "",
    customerName: r.order?.customer?.name ?? "",
    moldNo: r.mold?.mold_no ?? null,
    memo: r.memo,
    outstanding: saleOutstanding(line),
  };
}

export interface SaleFilters {
  customer?: string;
  order?: string;
  from?: string;
  to?: string;
}

/** 매출 목록 (최근 순). 조건 없으면 회사 전체 */
export async function listSales(companyId: string, f: SaleFilters = {}): Promise<SaleRow[]> {
  const supabase = await createClient();
  let q = supabase.from("sales").select(SALE_COLS).eq("company_id", companyId);
  if (f.order) q = q.eq("order_id", f.order);
  if (f.from) q = q.gte("sales_date", f.from);
  if (f.to) q = q.lte("sales_date", f.to);
  const { data } = await q.order("sales_date", { ascending: false }).order("created_at", { ascending: false }).limit(5000);
  const rows = ((data ?? []) as unknown as SaleRaw[]).map(toRow);
  return f.customer ? rows.filter((r) => r.customerId === f.customer) : rows;
}

/** S20 수주 목록: 수주별 매출액·미수금 */
export async function getSalesByOrder(companyId: string): Promise<Map<string, OrderSalesSummary>> {
  return salesByOrder(await listSales(companyId));
}

export interface PaymentRow {
  id: string;
  partnerId: string;
  customerName: string;
  paidOn: string;
  amount: number;
  method: PaymentMethod;
  memo: string | null;
  allocated: number;
  allocations: { salesId: string; amount: number; orderNo: string; salesDate: string }[];
}

type PayRaw = {
  id: string;
  partner_id: string;
  paid_on: string;
  amount: number;
  method: PaymentMethod;
  memo: string | null;
  partner: { name: string } | null;
  allocs: { sales_id: string; amount: number; sale: { sales_date: string; order: { order_no: string } | null } | null }[];
};

/** 수금 목록 (최근 순) */
export async function listPayments(companyId: string, f: { customer?: string; from?: string; to?: string; salesIds?: string[] } = {}): Promise<PaymentRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("payments")
    .select("id,partner_id,paid_on,amount,method,memo,partner:partners(name),allocs:payment_allocations(sales_id,amount,sale:sales(sales_date,order:orders(order_no)))")
    .eq("company_id", companyId);
  if (f.customer) q = q.eq("partner_id", f.customer);
  if (f.from) q = q.gte("paid_on", f.from);
  if (f.to) q = q.lte("paid_on", f.to);
  const { data } = await q.order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(5000);
  const rows = ((data ?? []) as unknown as PayRaw[]).map((p) => ({
    id: p.id,
    partnerId: p.partner_id,
    customerName: p.partner?.name ?? "",
    paidOn: p.paid_on,
    amount: Number(p.amount),
    method: p.method,
    memo: p.memo,
    allocated: (p.allocs ?? []).reduce((s, a) => s + Number(a.amount), 0),
    allocations: (p.allocs ?? []).map((a) => ({
      salesId: a.sales_id,
      amount: Number(a.amount),
      orderNo: a.sale?.order?.order_no ?? "",
      salesDate: a.sale?.sales_date ?? "",
    })),
  }));
  if (!f.salesIds) return rows;
  const ids = new Set(f.salesIds);
  return rows.filter((p) => p.allocations.some((a) => ids.has(a.salesId)));
}

export interface BacklogRow {
  id: string;
  orderNo: string;
  customerName: string;
  partName: string;
  dueDate: string;
  amount: number;
  supply: number;
  backlog: number;
}

/** S23 수주잔고 탭: 진행 중 수주의 수주금액 − 매출 공급가 */
export async function getBacklog(companyId: string, byOrder: Map<string, OrderSalesSummary>): Promise<BacklogRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select("id,order_no,part_name,due_date,amount,status,customer:partners(name)")
    .eq("company_id", companyId)
    .eq("status", "in_progress")
    .order("due_date")
    .limit(2000);
  return ((data ?? []) as unknown as { id: string; order_no: string; part_name: string; due_date: string; amount: number; status: OrderStatus; customer: { name: string } | null }[]).map(
    (o) => {
      const supply = byOrder.get(o.id)?.supply ?? 0;
      return {
        id: o.id,
        orderNo: o.order_no,
        customerName: o.customer?.name ?? "",
        partName: o.part_name,
        dueDate: o.due_date,
        amount: Number(o.amount),
        supply,
        backlog: Number(o.amount) - supply,
      };
    },
  );
}

/** S24 매출 등록: 고를 수주(취소 제외)와 그 수주의 금형 */
export async function getSaleFormOptions(companyId: string): Promise<
  { id: string; label: string; customerId: string; amount: number; molds: { id: string; label: string; amount: number }[] }[]
> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select("id,order_no,part_name,amount,customer_id,customer:partners(name),molds(id,mold_no,op_no,status,mold_finance(contract_amount))")
    .eq("company_id", companyId)
    .neq("status", "cancelled")
    .order("order_no", { ascending: false })
    .limit(500);
  type Raw = {
    id: string;
    order_no: string;
    part_name: string;
    amount: number;
    customer_id: string;
    customer: { name: string } | null;
    molds: { id: string; mold_no: string; op_no: string | null; status: string; mold_finance: { contract_amount: number } | { contract_amount: number }[] | null }[];
  };
  return ((data ?? []) as unknown as Raw[]).map((o) => ({
    id: o.id,
    label: `${o.order_no} · ${o.customer?.name ?? ""} · ${o.part_name}`,
    customerId: o.customer_id,
    amount: Number(o.amount),
    molds: (o.molds ?? [])
      .filter((m) => m.status !== "cancelled")
      .sort((a, b) => a.mold_no.localeCompare(b.mold_no))
      .map((m) => {
        const fin = Array.isArray(m.mold_finance) ? m.mold_finance[0] : m.mold_finance;
        return { id: m.id, label: [m.mold_no, m.op_no].filter(Boolean).join(" · "), amount: Number(fin?.contract_amount ?? 0) };
      }),
  }));
}
