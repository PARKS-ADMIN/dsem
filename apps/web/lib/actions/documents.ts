"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { MAX_UPLOAD_BYTES } from "@/lib/env";
import { friendlyError } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createAdminClient, createClient } from "@/lib/supabase/server";

const BUCKET = "documents";

/** 저장 경로에는 영문·숫자만 쓴다 (Supabase 저장소는 한글 경로를 받지 않는다). 원래 파일명은 DB 에 둔다 */
function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name);
  return m ? `.${m[1].toLowerCase()}` : "";
}

const prepSchema = z.object({
  moldId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().min(0),
});

/**
 * 1단계: 올릴 자리를 받는다. 서버가 권한을 확인한 뒤 2시간짜리 서명 업로드 주소를 만든다.
 * (파일은 브라우저가 Supabase 로 바로 보낸다 — 큰 3D 파일이 우리 서버를 거치지 않게)
 */
export async function prepareUpload(input: z.infer<typeof prepSchema>): Promise<{ path?: string; token?: string; error?: string }> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = prepSchema.safeParse(input);
  if (!parsed.success) return { error: t("common.inputCheck") };
  const { moldId, fileName, size } = parsed.data;
  if (size > MAX_UPLOAD_BYTES) return { error: t("molds.docs.tooBig", { name: fileName, max: `${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB` }) };

  // 이 금형이 내 회사 것인지 (RLS 로 확인)
  const supabase = await createClient();
  const { data: mold } = await supabase.from("molds").select("id").eq("id", moldId).eq("company_id", ctx.company.id).maybeSingle();
  if (!mold) return { error: t("common.noPermission") };

  const path = `${ctx.company.id}/${moldId}/${crypto.randomUUID()}${extOf(fileName)}`;
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: t("molds.docs.storageMissing") };
  return { path, token: data.token };
}

const confirmSchema = z.object({
  moldId: z.string().uuid(),
  path: z.string().min(10).max(300),
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().min(0),
  mime: z.string().max(200),
  replacesId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
});

/** 2단계: 다 올렸으면 문서 기록을 남긴다. 새 리비전이면 이전 것을 '대체됨'으로 표시 */
export async function confirmUpload(input: z.infer<typeof confirmSchema>): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return { error: t("common.inputCheck") };
  const v = parsed.data;
  if (!v.path.startsWith(`${ctx.company.id}/${v.moldId}/`)) return { error: t("common.noPermission") };

  // 파일이 정말 올라갔는지 저장소에 확인
  const { error: infoErr } = await createAdminClient().storage.from(BUCKET).info(v.path);
  if (infoErr) return { error: t("molds.docs.failed", { name: v.fileName }) };

  const supabase = await createClient();
  let revision = 0;
  if (v.replacesId) {
    const { data: prev } = await supabase
      .from("documents")
      .select("revision,superseded_by")
      .eq("id", v.replacesId)
      .eq("mold_id", v.moldId)
      .maybeSingle();
    if (!prev || prev.superseded_by) return { error: t("common.inputCheck") };
    revision = Number(prev.revision) + 1;
  }
  const { data: doc, error } = await supabase
    .from("documents")
    .insert({
      company_id: ctx.company.id,
      mold_id: v.moldId,
      file_name: v.fileName,
      storage_path: v.path,
      mime_type: v.mime || null,
      size_bytes: v.size,
      revision,
      note: v.note || null,
    })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error) };
  if (v.replacesId) {
    const { error: upErr } = await supabase.from("documents").update({ superseded_by: doc.id }).eq("id", v.replacesId);
    if (upErr) return { error: friendlyError(upErr) };
  }
  refresh();
  return { ok: true };
}

/** 내려받기·미리보기: 1시간짜리 서명 주소 (PRD 8.5). 읽을 권한은 RLS 로 확인 */
export async function getDocumentUrl(docId: string, mode: "download" | "preview"): Promise<{ url?: string; error?: string }> {
  await requireMember();
  if (!z.string().uuid().safeParse(docId).success) return { error: t("common.inputCheck") };
  const supabase = await createClient();
  const { data: doc } = await supabase.from("documents").select("storage_path,file_name").eq("id", docId).maybeSingle();
  if (!doc) return { error: t("common.noPermission") };
  const { data, error } = await createAdminClient()
    .storage.from(BUCKET)
    .createSignedUrl(doc.storage_path as string, 3600, mode === "download" ? { download: doc.file_name as string } : undefined);
  if (error || !data) return { error: t("molds.docs.storageMissing") };
  return { url: data.signedUrl };
}
