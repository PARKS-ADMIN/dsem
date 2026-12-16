import "server-only";
import { listChanges, type ChangeListFilters, type ChangeRow } from "@/lib/data/changes";
import { cleanQuery } from "@/lib/data/orders";
import { createClient } from "@/lib/supabase/server";

/** 변경 목록 — 화면(S60)과 같은 조회. 금형 id 를 주면 그 금형 것만 */
export async function getChangesForAi(companyId: string, f: ChangeListFilters): Promise<ChangeRow[]> {
  return listChanges(companyId, f);
}

export interface DocHit {
  moldId: string | null;
  moldNo: string | null;
  fileName: string;
  revision: number;
  createdAt: string;
}

/** 도면·문서 최신 리비전 찾기 (사용자 권한, RLS) */
export async function getDocumentsForAi(companyId: string, f: { moldIds?: string[]; keyword?: string }): Promise<DocHit[]> {
  const supabase = await createClient();
  let q = supabase
    .from("documents")
    .select("mold_id,file_name,revision,created_at,mold:molds(mold_no)")
    .eq("company_id", companyId)
    .is("superseded_by", null);
  if (f.moldIds) q = q.in("mold_id", f.moldIds);
  const text = cleanQuery(f.keyword);
  if (text) q = q.ilike("file_name", `%${text}%`);
  const { data } = await q.order("created_at", { ascending: false }).limit(200);
  return ((data ?? []) as unknown as { mold_id: string | null; file_name: string; revision: number; created_at: string; mold: { mold_no: string } | { mold_no: string }[] | null }[]).map((d) => {
    const m = Array.isArray(d.mold) ? d.mold[0] : d.mold;
    return { moldId: d.mold_id, moldNo: m?.mold_no ?? null, fileName: d.file_name, revision: d.revision, createdAt: d.created_at };
  });
}
