import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Partner } from "@/lib/types";

const COLS = "id,name,is_customer,is_supplier,is_outsourcer,biz_no,contact_name,phone,email,memo,active";

export async function getPartners(companyId: string, opts?: { customersOnly?: boolean; activeOnly?: boolean }): Promise<Partner[]> {
  const supabase = await createClient();
  let q = supabase.from("partners").select(COLS).eq("company_id", companyId);
  if (opts?.customersOnly) q = q.eq("is_customer", true);
  if (opts?.activeOnly) q = q.eq("active", true);
  const { data } = await q.order("active", { ascending: false }).order("name");
  return (data ?? []) as Partner[];
}

/** 거래처별 수주 건수 (거래처 표의 '수주' 칸) */
export async function getOrderCountsByPartner(companyId: string): Promise<Record<string, number>> {
  const supabase = await createClient();
  const { data } = await supabase.from("orders").select("customer_id").eq("company_id", companyId).neq("status", "cancelled");
  const out: Record<string, number> = {};
  for (const r of data ?? []) out[r.customer_id as string] = (out[r.customer_id as string] ?? 0) + 1;
  return out;
}
