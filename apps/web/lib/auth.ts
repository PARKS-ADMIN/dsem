import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Company, Membership, Profile, Role } from "@/lib/types";

export interface AppContext {
  userId: string;
  email: string | null;
  userMeta: Record<string, unknown>;
  profile: Profile;
  memberships: Membership[];
  /** 지금 보고 있는 회사의 소속 (없으면 null) */
  membership: Membership | null;
}

export interface ActiveContext extends AppContext {
  membership: Membership & { status: "active" };
  company: Company;
  role: Role;
}

/** 로그인 정보 + 소속 회사. 로그인 안 했으면 null */
export async function getContext(): Promise<AppContext | null> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;
  const userId = claims.sub;

  const [{ data: profile }, { data: rows }] = await Promise.all([
    supabase.from("profiles").select("id,name,email,last_company_id").eq("id", userId).maybeSingle(),
    supabase
      .from("memberships")
      .select("id,company_id,role,status,company:companies(id,name,onboarding_done)")
      .eq("user_id", userId)
      .order("created_at"),
  ]);

  const memberships = (rows ?? []) as unknown as Membership[];
  const p: Profile = (profile as Profile | null) ?? { id: userId, name: "", email: claims.email ?? null, last_company_id: null };

  const pick =
    memberships.find((m) => m.company_id === p.last_company_id && m.status === "active") ??
    memberships.find((m) => m.status === "active") ??
    memberships.find((m) => m.company_id === p.last_company_id) ??
    memberships.find((m) => m.status === "pending") ??
    memberships[0] ??
    null;

  return {
    userId,
    email: (claims.email as string | undefined) ?? p.email,
    userMeta: (claims.user_metadata as Record<string, unknown> | undefined) ?? {},
    profile: p,
    memberships,
    membership: pick,
  };
}

/**
 * 앱 화면용: 승인된 소속이 있어야 한다. 아니면 알맞은 화면으로 보낸다.
 * roles 를 주면 그 역할만 허용한다.
 */
export async function requireMember(opts?: { roles?: Role[]; allowOnboarding?: boolean }): Promise<ActiveContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const m = ctx.membership;
  if (!m) redirect("/start");
  if (m.status === "pending") redirect("/pending");
  if (m.status !== "active") redirect("/start");

  const supabase = await createClient();
  const { data: company } = await supabase
    .from("companies")
    .select("id,name,biz_no,mold_no_prefix,work_start,work_end,lunch_start,lunch_end,work_days,target_cost_ratio,due_buffer_days,onboarding_done")
    .eq("id", m.company_id)
    .single();
  if (!company) redirect("/start");

  if (!opts?.allowOnboarding && m.role === "admin" && !company.onboarding_done) redirect("/onboarding");
  if (opts?.roles && !opts.roles.includes(m.role)) redirect("/?denied=1");

  return { ...ctx, membership: m as ActiveContext["membership"], company: company as Company, role: m.role };
}

export function canEdit(role: Role) {
  return role === "admin" || role === "manager";
}
