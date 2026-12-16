import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { KIOSK_COOKIE } from "@/lib/shop/session";

/** 홈 화면에 설치한 앱의 시작 주소 (D-075). 현장 단말로 등록된 기기는 바로 현장 화면, 나머지는 홈(로그인 안 했으면 로그인). */
export async function GET(request: NextRequest) {
  const jar = await cookies();
  const to = jar.get(KIOSK_COOKIE)?.value ? "/shop" : "/";
  return NextResponse.redirect(new URL(to, request.url));
}
