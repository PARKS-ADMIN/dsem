import { getContext } from "@/lib/auth";
import { toCsv } from "@/lib/filters";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createAdminClient } from "@/lib/supabase/server";
import { makeZip } from "@/lib/zip";

/** 회사 데이터 표 (company_id 가 있는 업무 표). 순서 = zip 안 파일 순서 */
const EXPORT_TABLES = [
  "orders", "molds", "mold_finance", "mold_parts", "mold_tasks", "documents",
  "work_logs", "work_log_pauses", "downtime_events",
  "equipment", "equipment_events", "processes", "process_templates", "process_template_steps",
  "partners", "purchase_orders", "purchase_order_items",
  "change_records", "cost_adjustments", "labor_rates",
  "sales", "payments", "payment_allocations",
  "workers", "memberships", "downtime_reasons", "defect_types",
  "kiosk_devices", "api_keys", "ai_queries", "audit_logs",
] as const;

/** 비밀번호·키·토큰 같은 값은 내려받기에서 뺀다 */
const SECRET_COLUMNS = new Set(["key_hash", "token_hash", "pin_hash"]);
const PAGE = 1000;

/** 기록(감사로그) 안의 행 사본에 들어 있는 비밀 칸도 뺀다 */
function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !SECRET_COLUMNS.has(k)).map(([k, x]) => [k, scrub(x)]));
  }
  return v;
}

/** 엑셀에서 수식으로 실행되지 않게 = + @ 로 시작하는 글자는 앞에 ' 를 붙인다 */
function cell(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = typeof v === "object" ? JSON.stringify(scrub(v)) : String(v);
  return /^[=+@\t\r]|^-[^\d]/.test(s) ? `'${s}` : s;
}

/** S100 [전체 데이터 내려받기] — 표마다 CSV 한 개, zip 으로 묶음 (관리자만) */
export async function GET() {
  const ctx = await getContext();
  const m = ctx?.membership;
  if (!ctx || !m || m.status !== "active" || m.role !== "admin") {
    return new Response(t("common.noPermission"), { status: 403 });
  }
  const companyId = m.company_id;
  const db = createAdminClient();
  const files: { name: string; data: string }[] = [];

  const { data: company } = await db.from("companies").select("*").eq("id", companyId).single();
  if (company) files.push({ name: "companies.csv", data: csvOf([company]) });

  for (const table of EXPORT_TABLES) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from(table).select("*").eq("company_id", companyId).order(table === "mold_finance" ? "mold_id" : "id").range(from, from + PAGE - 1);
      if (error) {
        console.error("[export]", table, error.message);
        break;
      }
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    files.push({ name: `${table}.csv`, data: csvOf(rows) });
  }

  // 사용자 이름 (이 회사 사람만)
  const { data: members } = await db.from("memberships").select("user_id").eq("company_id", companyId);
  const ids = (members ?? []).map((x) => x.user_id as string);
  const { data: profiles } = ids.length ? await db.from("profiles").select("id,name").in("id", ids) : { data: [] };
  files.push({ name: "profiles.csv", data: csvOf(profiles ?? []) });

  files.push({ name: "README.txt", data: t("settings.export.readme", { date: kstToday(), n: files.length }) });

  const zip = makeZip(files);
  const name = `dsem-data-${kstToday()}.zip`;
  return new Response(new Uint8Array(zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}

function csvOf(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return toCsv([], []);
  const header = Object.keys(rows[0]).filter((k) => !SECRET_COLUMNS.has(k));
  return toCsv(header, rows.map((r) => header.map((k) => cell(r[k]))));
}
