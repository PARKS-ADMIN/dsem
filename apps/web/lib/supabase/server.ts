import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, getSupabaseSecretKey } from "@/lib/env";

/** 로그인한 사용자 권한으로 접속 (RLS 적용). 서버 컴포넌트·서버 액션·라우트 핸들러에서 사용 */
export async function createClient() {
  const cookieStore = await cookies();
  // Supabase 클라이언트는 만들 때 Date.now() 를 읽는다. Cache Components 의 사전 렌더 단계에서는
  // 여기서 멈추고, 실제 요청을 처리할 때만 진행되게 한다 (docs/DECISIONS.md D-002)
  await io();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // 서버 컴포넌트에서는 쿠키를 쓸 수 없다. proxy.ts 가 세션을 갱신하므로 무시해도 된다.
        }
      },
    },
  });
}

/**
 * 서비스 키 접속 (RLS 무시). 현장 단말(/api/kiosk/*)·설비 수신 API 처럼
 * 로그인 세션이 없는 서버 코드에서만 쓴다. 모든 쿼리에 company_id 조건을 반드시 넣을 것 (PRD 8.5).
 */
export function createAdminClient() {
  return createSupabaseClient(SUPABASE_URL, getSupabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
