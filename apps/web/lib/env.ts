/**
 * 환경변수. Supabase 대시보드의 새 키 이름(publishable/secret)과 예전 이름(anon/service_role)을 모두 받는다.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_PUBLISHABLE_KEY.length > 0;
}

/** 서버 전용. 클라이언트 코드에서 import 하지 말 것 */
export function getSupabaseSecretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SECRET_KEY 환경변수가 없습니다");
  return key;
}

/** 이메일 링크에 넣을 사이트 주소 (예: https://mes.daesung.co.kr) */
export function getSiteUrl(fallbackOrigin?: string): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return (fallbackOrigin ?? "http://localhost:3000").replace(/\/$/, "");
}

/**
 * 파일 1개 최대 크기. Supabase 무료 요금제는 파일당 50MB 가 한계라 기본값 50.
 * 요금제를 올리면 Vercel 환경변수 NEXT_PUBLIC_MAX_UPLOAD_MB=500 으로 늘린다 (PRD S31: 500MB)
 */
export const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) > 0 ? Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) : 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
