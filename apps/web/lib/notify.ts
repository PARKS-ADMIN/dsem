import "server-only";
import { equipmentAlerts, moldAlerts, openLogAlerts, toKstDate, type Alert, type AlertMold } from "@mes/core";
import { calendarOf } from "@/lib/calendar";
import { getEquipmentBoard } from "@/lib/data/equipment";
import { recalcMolds } from "@/lib/metrics";
import { t } from "@/lib/i18n";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * 시간이 지나서 생기는 알림 만들기 (S101, D-071).
 * 회사마다 5분에 한 번만 실제로 점검한다. 같은 일·같은 사람에게는 한 번만 (ref_key).
 * 화면 응답을 늦추지 않도록 레이아웃에서 after() 로 부른다. 실패해도 화면에는 영향 없음.
 */
export async function refreshNotifications(companyId: string, nowMs = Date.now(), force = false): Promise<number> {
  const db = createAdminClient();
  try {
    if (!force) {
      const { data: claimed, error } = await db.rpc("claim_notification_check", { p_company_id: companyId });
      if (error || !claimed) return 0;
    }
    const today = toKstDate(new Date(nowMs));
    // 날이 바뀌면 진행 중 금형의 진척률·예상완료·신호등을 다시 계산 (아무도 안 고쳐도 시간이 지나면 지연이 된다, D-077).
    // 한 번도 계산되지 않은 금형(데모·옮겨 온 데이터)은 상태와 상관없이 한 번 계산한다.
    const { data: stale } = await db
      .from("molds")
      .select("id")
      .eq("company_id", companyId)
      .or(`metrics_date.is.null,and(status.not.in.(done,delivered,cancelled),metrics_date.lt.${today})`)
      .limit(500);
    if (stale?.length) await recalcMolds(companyId, stale.map((m) => m.id as string));
    const [{ data: company }, { data: members }, { data: molds }, { data: logs }] = await Promise.all([
      db.from("companies").select("work_start,work_end,lunch_start,lunch_end,work_days").eq("id", companyId).single(),
      db.from("memberships").select("user_id,role").eq("company_id", companyId).eq("status", "active"),
      db
        .from("molds")
        .select("id,mold_no,due_date,expected_finish,progress_pct,signal,status,manager_user_id")
        .eq("company_id", companyId)
        .not("status", "in", "(done,delivered,cancelled)")
        .not("due_date", "is", null),
      db.from("work_logs").select("id,started_at,worker_id,mold_id").eq("company_id", companyId).is("ended_at", null).limit(500),
    ]);
    if (!company) return 0;
    const cal = calendarOf(company);

    const openLogs = logs ?? [];
    const [{ data: workers }, { data: logMolds }] = await Promise.all([
      db.from("workers").select("id,name").eq("company_id", companyId).in("id", [...new Set(openLogs.map((l) => l.worker_id as string))]),
      db.from("molds").select("id,mold_no").eq("company_id", companyId).in("id", [...new Set(openLogs.map((l) => l.mold_id as string))]),
    ]);
    const workerName = new Map((workers ?? []).map((w) => [w.id as string, w.name as string]));
    const moldNo = new Map((logMolds ?? []).map((m) => [m.id as string, m.mold_no as string]));

    const board = await getEquipmentBoard(companyId, cal, nowMs);
    const alerts: Alert[] = [
      ...moldAlerts((molds ?? []) as AlertMold[], today),
      ...openLogAlerts(
        openLogs.map((l) => ({
          id: l.id as string,
          started_at: l.started_at as string,
          workerName: workerName.get(l.worker_id as string) ?? "",
          moldNo: moldNo.get(l.mold_id as string) ?? "",
        })),
        cal,
        nowMs,
      ),
      ...equipmentAlerts(board.cards, nowMs),
    ];

    const active = new Set((members ?? []).map((m) => m.user_id as string));
    const office = (members ?? []).filter((m) => m.role === "admin" || m.role === "manager").map((m) => m.user_id as string);
    const rows = alerts.flatMap((a) => {
      const to = new Set(office);
      if (a.alsoUserId && active.has(a.alsoUserId)) to.add(a.alsoUserId);
      return [...to].map((userId) => ({
        company_id: companyId,
        user_id: userId,
        type: a.type,
        ref_key: a.ref,
        title: t(`notifications.kind.${a.type}.title`, a.params),
        body: t(`notifications.kind.${a.type}.body`, a.params),
        link: a.link,
      }));
    });
    let added = 0;
    if (rows.length) {
      const { data } = await db.from("notifications").upsert(rows, { onConflict: "user_id,type,ref_key", ignoreDuplicates: true }).select("id");
      added = data?.length ?? 0;
    }
    await db.rpc("notify_overdue_purchase_orders", { p_company_id: companyId });
    return added;
  } catch (e) {
    console.error("[notify]", e);
    return 0;
  }
}

/** 알림 주소는 우리 화면 안쪽(/로 시작, //는 안 됨)만 허용 */
export function safeLink(link: string | null | undefined): string {
  return link && link.startsWith("/") && !link.startsWith("//") && !link.startsWith("/\\") ? link : "/notifications";
}
