"use server";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** 👍 / 👎 저장 (내 질문만, 열 권한으로 feedback 만 바뀜) */
export async function setAiFeedback(id: string, value: 1 | -1 | null): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || ![1, -1, null].includes(value)) return false;
  const ctx = await getContext();
  if (!ctx?.membership) return false;
  const db = await createClient();
  const { error } = await db.from("ai_queries").update({ feedback: value }).eq("id", id).eq("user_id", ctx.userId);
  return !error;
}

/** 최근 검색 10개 (내 것, 같은 질문은 한 번) */
export async function getRecentQuestions(): Promise<string[]> {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m) return [];
  const db = await createClient();
  const { data } = await db.from("ai_queries").select("question").eq("company_id", m.company_id).eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(40);
  return [...new Set((data ?? []).map((r) => r.question as string))].slice(0, 10);
}
