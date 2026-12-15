import type { Metadata } from "next";
import { InvitePanel } from "@/components/settings/invite-panel";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getInvites, getMembers } from "@/lib/data/settings";
import { getSiteUrl } from "@/lib/env";
import { t } from "@/lib/i18n";
import { MemberActions } from "./member-actions";

export const metadata: Metadata = { title: t("settings.users") };
export const instant = false;

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export default async function UsersSettingsPage() {
  const ctx = await requireMember({ roles: ["admin"] });
  const [members, invites] = await Promise.all([getMembers(ctx.company.id), getInvites(ctx.company.id)]);
  const pending = members.filter((m) => m.status === "pending");
  const others = members.filter((m) => m.status !== "pending");

  return (
    <>
      <PageHeader title={t("settings.users")} />
      <div className="space-y-6">
        <Card>
          <CardTitle>
            {t("settings.pendingList")} <Badge tone={pending.length ? "warn" : "neutral"}>{pending.length}</Badge>
          </CardTitle>
          {pending.length === 0 ? (
            <p className="text-[15px] text-slate-500">{t("settings.noPending")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {pending.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-48 flex-1">
                    <p className="font-semibold">{m.name}</p>
                    <p className="text-sm text-slate-500">{m.email} · {fmt(m.createdAt)}</p>
                  </div>
                  <MemberActions membershipId={m.id} role={m.role} status={m.status} mode="approve" />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>{t("settings.members")}</CardTitle>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[15px]">
              <thead className="text-left text-sm text-slate-500">
                <tr>
                  <th className="py-2 font-semibold">{t("auth.name")}</th>
                  <th className="py-2 font-semibold">{t("auth.email")}</th>
                  <th className="py-2 font-semibold">{t("settings.status")}</th>
                  <th className="py-2 font-semibold">{t("settings.role")}</th>
                </tr>
              </thead>
              <tbody>
                {others.map((m) => (
                  <tr key={m.id} className="border-t border-slate-100 align-middle">
                    <td className="py-2.5 font-semibold">
                      {m.name}
                      {m.userId === ctx.userId && <span className="ml-2 text-xs text-slate-400">(나)</span>}
                    </td>
                    <td className="py-2.5 text-slate-600">{m.email}</td>
                    <td className="py-2.5">
                      <Badge tone={m.status === "active" ? "ok" : "neutral"}>{t(`status.${m.status}`)}</Badge>
                    </td>
                    <td className="py-2.5">
                      <MemberActions membershipId={m.id} role={m.role} status={m.status} mode="manage" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardTitle>{t("settings.invites")}</CardTitle>
          <InvitePanel siteUrl={getSiteUrl()} />
          {invites.length > 0 && (
            <ul className="mt-5 space-y-1 text-sm text-slate-600">
              {invites.map((iv) => (
                <li key={iv.id} className="flex flex-wrap gap-3">
                  <code className="font-mono font-bold tracking-widest text-slate-800">{iv.code}</code>
                  <span>{t(`roles.${iv.role}`)}</span>
                  <span>
                    {t("settings.expires")} {fmt(iv.expires_at)}
                  </span>
                  <span>
                    {t("settings.used")} {iv.used_count}/{iv.max_uses}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
