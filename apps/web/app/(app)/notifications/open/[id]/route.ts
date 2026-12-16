import { NextResponse, type NextRequest } from "next/server";
import { safeLink } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";

/** 알림 누르기 → 읽음 표시 후 해당 화면으로 (S101). 내 알림만(RLS). */
export async function GET(request: NextRequest, ctx: RouteContext<"/notifications/open/[id]">) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return NextResponse.redirect(new URL("/login", request.url));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.redirect(new URL("/notifications", request.url));
  const { data } = await supabase.from("notifications").select("link,read_at").eq("id", id).maybeSingle();
  if (!data) return NextResponse.redirect(new URL("/notifications", request.url));
  if (!data.read_at) await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
  return NextResponse.redirect(new URL(safeLink(data.link as string | null), request.url));
}
