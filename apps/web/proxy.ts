import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // 정적 파일·이미지·설비 수신 API·현장 단말 API 는 제외 (각자 키로 인증)
    "/((?!_next/static|_next/image|favicon.ico|sw.js|api/v1|api/kiosk|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)",
  ],
};
