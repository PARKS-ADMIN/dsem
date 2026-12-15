import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getContext } from "@/lib/auth";
import { getSupabaseSecretKey } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

/**
 * 현장 화면(S40~S42) 사용자 확인 (PRD 4.3, 8.5, D-023)
 *
 * 1) 공용 태블릿(현장 단말): 관리자가 등록하면 그 기기에 무작위 토큰 쿠키(httpOnly)가 생긴다.
 *    DB 에는 토큰의 해시만 둔다. 작업자가 PIN 을 맞히면 12시간짜리 서명 쿠키로 작업자를 기억한다.
 * 2) 개인 폰: 이메일로 로그인한 사용자 중 작업자 명단에 계정이 연결된 사람.
 *
 * 현장 기록은 서버가 여기서 작업자를 확인한 뒤 서비스 키로 쓴다. 모든 쿼리에 company_id 조건 필수.
 */

export const KIOSK_COOKIE = "dsem_kiosk";
export const KIOSK_WORKER_COOKIE = "dsem_kiosk_worker";
export const KIOSK_WORKER_HOURS = 12;

export interface KioskDevice {
  id: string;
  company_id: string;
  name: string;
}

export interface ShopCompany {
  id: string;
  name: string;
  work_start: string;
  work_end: string;
  lunch_start: string;
  lunch_end: string;
  work_days: number[];
}

export interface ShopActor {
  mode: "kiosk" | "user";
  companyId: string;
  workerId: string;
  workerName: string;
  deviceId: string | null;
  deviceName: string | null;
  /** 로그인 사용자의 역할 (단말이면 null) */
  role: Role | null;
}

export type ShopState =
  | { kind: "actor"; actor: ShopActor; company: ShopCompany }
  | { kind: "pick"; device: KioskDevice; company: ShopCompany; workers: { id: string; name: string }[] }
  | { kind: "login" }
  | { kind: "pending" }
  | { kind: "unlinked"; role: Role; company: ShopCompany };

export function newKioskToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function signingKey(): Buffer {
  return createHash("sha256").update(`dsem-kiosk-worker:${getSupabaseSecretKey()}`).digest();
}

function sign(payload: string): string {
  return createHmac("sha256", signingKey()).update(payload).digest("base64url");
}

/** 작업자 선택 쿠키 값: 단말id.작업자id.만료(ms).서명 */
export function workerCookieValue(deviceId: string, workerId: string, now = Date.now()): string {
  const payload = `${deviceId}.${workerId}.${now + KIOSK_WORKER_HOURS * 3600_000}`;
  return `${payload}.${sign(payload)}`;
}

export function readWorkerCookie(value: string | undefined, deviceId: string, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [dev, worker, exp, sig] = parts;
  const expected = Buffer.from(sign(`${dev}.${worker}.${exp}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (dev !== deviceId || !(Number(exp) > now)) return null;
  return worker;
}

export const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

async function loadCompany(companyId: string): Promise<ShopCompany | null> {
  const { data } = await createAdminClient()
    .from("companies")
    .select("id,name,work_start,work_end,lunch_start,lunch_end,work_days")
    .eq("id", companyId)
    .maybeSingle();
  return (data as ShopCompany | null) ?? null;
}

/** 이 기기가 등록된 현장 단말이면 그 단말 (아니면 null) */
export async function getKioskDevice(): Promise<KioskDevice | null> {
  const jar = await cookies();
  const token = jar.get(KIOSK_COOKIE)?.value;
  await io();
  if (!token || token.length < 20) return null;
  const db = createAdminClient();
  const { data } = await db
    .from("kiosk_devices")
    .select("id,company_id,name,last_seen_at")
    .eq("token_hash", hashToken(token))
    .eq("active", true)
    .maybeSingle();
  if (!data) return null;
  // 마지막 사용 시각: 5분에 한 번만 기록
  if (!data.last_seen_at || Date.now() - Date.parse(data.last_seen_at) > 5 * 60_000) {
    await db.from("kiosk_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  }
  return { id: data.id, company_id: data.company_id, name: data.name };
}

/** 현장 화면에서 지금 누가 작업하는지. 단말 등록이 로그인보다 우선한다 */
export async function getShopState(): Promise<ShopState> {
  const device = await getKioskDevice();
  const db = createAdminClient();

  if (device) {
    const company = await loadCompany(device.company_id);
    if (!company) return { kind: "login" };
    const jar = await cookies();
    const workerId = readWorkerCookie(jar.get(KIOSK_WORKER_COOKIE)?.value, device.id);
    if (workerId) {
      const { data: w } = await db
        .from("workers")
        .select("id,name")
        .eq("company_id", device.company_id)
        .eq("id", workerId)
        .eq("active", true)
        .maybeSingle();
      if (w) {
        return {
          kind: "actor",
          company,
          actor: {
            mode: "kiosk",
            companyId: device.company_id,
            workerId: w.id,
            workerName: w.name,
            deviceId: device.id,
            deviceName: device.name,
            role: null,
          },
        };
      }
    }
    const { data: workers } = await db
      .from("workers")
      .select("id,name")
      .eq("company_id", device.company_id)
      .eq("active", true)
      .order("sort")
      .order("name");
    const ids = (workers ?? []).map((w) => w.id as string);
    const { data: pins } = ids.length ? await db.from("worker_pins").select("worker_id").in("worker_id", ids) : { data: [] };
    const withPin = new Set((pins ?? []).map((p) => p.worker_id as string));
    return {
      kind: "pick",
      device,
      company,
      workers: (workers ?? []).filter((w) => withPin.has(w.id)).map((w) => ({ id: w.id as string, name: w.name as string })),
    };
  }

  const ctx = await getContext();
  if (!ctx) return { kind: "login" };
  const m = ctx.membership;
  if (!m || m.status !== "active") return { kind: "pending" };
  const company = await loadCompany(m.company_id);
  if (!company) return { kind: "pending" };
  const { data: w } = await db
    .from("workers")
    .select("id,name")
    .eq("company_id", m.company_id)
    .eq("user_id", ctx.userId)
    .eq("active", true)
    .maybeSingle();
  if (!w) return { kind: "unlinked", role: m.role, company };
  return {
    kind: "actor",
    company,
    actor: {
      mode: "user",
      companyId: m.company_id,
      workerId: w.id,
      workerName: w.name,
      deviceId: null,
      deviceName: null,
      role: m.role,
    },
  };
}

/** 서버 액션용: 작업자가 확인되지 않으면 null */
export async function getShopActor(): Promise<{ actor: ShopActor; company: ShopCompany } | null> {
  const s = await getShopState();
  return s.kind === "actor" ? { actor: s.actor, company: s.company } : null;
}
