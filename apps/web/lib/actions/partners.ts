"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const text = (max: number) => z.string().trim().max(max).optional().default("");

const rowSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  name: z.string().trim().max(100),
  is_customer: z.boolean(),
  is_supplier: z.boolean(),
  is_outsourcer: z.boolean(),
  biz_no: text(20),
  contact_name: text(50),
  phone: text(30),
  email: text(100),
  memo: text(500),
  active: z.boolean().default(true),
});

/** S54 거래처 표 저장 (엑셀형: 바뀐 줄 전부 저장) */
export async function savePartners(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  let rows: z.infer<typeof rowSchema>[];
  try {
    rows = z.array(rowSchema).parse(JSON.parse(String(formData.get("rows") ?? "[]")));
  } catch {
    return { error: t("common.inputCheck") };
  }
  const supabase = await createClient();
  for (const r of rows) {
    if (!r.name) {
      if (r.id) return { error: t("partners.nameRequired") };
      continue;
    }
    const values = {
      name: r.name,
      is_customer: r.is_customer,
      is_supplier: r.is_supplier,
      is_outsourcer: r.is_outsourcer,
      biz_no: r.biz_no || null,
      contact_name: r.contact_name || null,
      phone: r.phone || null,
      email: r.email || null,
      memo: r.memo || null,
      active: r.active,
    };
    const { error } = r.id
      ? await supabase.from("partners").update(values).eq("id", r.id).eq("company_id", ctx.company.id)
      : await supabase.from("partners").insert({ ...values, company_id: ctx.company.id });
    if (error) return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true, message: t("common.saved") };
}

/** 수주 등록 화면의 [+ 새 고객사]: 이름만으로 고객사를 바로 추가하고 id 를 돌려준다 */
export async function quickAddCustomer(name: string): Promise<{ id?: string; name?: string; error?: string }> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const clean = name.trim().slice(0, 100);
  if (!clean) return { error: t("partners.nameRequired") };
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("partners")
    .select("id,name,is_customer")
    .eq("company_id", ctx.company.id)
    .eq("name", clean)
    .maybeSingle();
  if (existing) {
    if (!existing.is_customer) await supabase.from("partners").update({ is_customer: true, active: true }).eq("id", existing.id);
    return { id: existing.id as string, name: existing.name as string };
  }
  const { data, error } = await supabase
    .from("partners")
    .insert({ company_id: ctx.company.id, name: clean, is_customer: true })
    .select("id,name")
    .single();
  if (error) return { error: friendlyError(error) };
  return { id: data.id as string, name: data.name as string };
}
