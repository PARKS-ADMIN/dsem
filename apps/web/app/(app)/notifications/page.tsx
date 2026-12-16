import type { Metadata } from "next";
import { Button, Card, PageHeader, cx } from "@/components/ui";
import { markAllNotificationsRead } from "@/lib/actions/settings";
import { requireMember } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: t("notifications.title") };
export const instant = false;

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

export default async function NotificationsPage() {
  const ctx = await requireMember();
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .select("id,title,body,link,read_at,created_at")
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(100);
  const items = data ?? [];

  return (
    <>
      <PageHeader
        title={t("notifications.title")}
        actions={
          <form action={markAllNotificationsRead}>
            <Button type="submit" variant="secondary">
              {t("notifications.markAll")}
            </Button>
          </form>
        }
      />
      <Card className="p-0">
        {items.length === 0 ? (
          <p className="p-6 text-[15px] text-slate-500">{t("notifications.empty")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => (
              <li key={n.id as string}>
                <a
                  href={`/notifications/open/${n.id as string}`}
                  data-testid="notification-item"
                  className={cx("flex items-start gap-3 px-5 py-4 hover:bg-slate-50", !n.read_at && "bg-brand-50/60")}
                >
                  {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="안 읽음" />}
                  <span className="flex-1">
                    <span className="block text-[15px] font-semibold">{n.title as string}</span>
                    {n.body && <span className="block text-sm text-slate-600">{n.body as string}</span>}
                  </span>
                  <span className="text-sm text-slate-500 num">{fmt(n.created_at as string)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
