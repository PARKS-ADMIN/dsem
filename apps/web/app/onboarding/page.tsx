import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { CompanyForm } from "@/components/settings/company-form";
import { EquipmentEditor } from "@/components/settings/equipment-editor";
import { InvitePanel } from "@/components/settings/invite-panel";
import { TemplateEditor } from "@/components/settings/template-editor";
import { WorkersPanel } from "@/components/settings/workers-panel";
import { Button, Card, buttonClass, cx } from "@/components/ui";
import { finishOnboarding } from "@/lib/actions/settings";
import { getContext, requireMember } from "@/lib/auth";
import { getDefaultRate, getEquipmentRows, getTemplates, getWorkers } from "@/lib/data/settings";
import { getSiteUrl } from "@/lib/env";
import { t, tList } from "@/lib/i18n";
import { CreateCompanyForm } from "./create-company-form";

export const metadata: Metadata = { title: t("onboarding.title") };
export const instant = false;

/** S06 회사 설정 마법사 (4단계) */
export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const active = ctx.memberships.find((m) => m.status === "active");
  const pending = ctx.memberships.find((m) => m.status === "pending");

  // 아직 회사가 없다 → 회사 이름만 받는다
  if (!active) {
    if (pending) redirect("/pending");
    return (
      <Shell step={0}>
        <Card>
          <h2 className="mb-1 text-lg font-bold">{t("start.createTitle")}</h2>
          <p className="mb-5 text-[15px] text-slate-600">{t("onboarding.companyName")}을 입력하면 기본 공정·템플릿이 자동으로 준비됩니다.</p>
          <CreateCompanyForm />
        </Card>
      </Shell>
    );
  }

  const full = await requireMember({ allowOnboarding: true });
  if (full.role !== "admin" || full.company.onboarding_done) redirect("/");

  const sp = await searchParams;
  const step = Math.min(4, Math.max(1, Number(Array.isArray(sp.step) ? sp.step[0] : sp.step) || 1));
  const companyId = full.company.id;

  return (
    <Shell step={step}>
      {step === 1 && (
        <Card>
          <CompanyForm company={full.company} defaultRate={await getDefaultRate(companyId)} />
        </Card>
      )}
      {step === 2 && (
        <Card>
          <h2 className="mb-1 text-lg font-bold">{t("onboarding.equipmentTitle")}</h2>
          <p className="mb-5 text-[15px] text-slate-600">{t("onboarding.equipmentBody")}</p>
          <EquipmentStep companyId={companyId} />
        </Card>
      )}
      {step === 3 && (
        <Card>
          <h2 className="mb-1 text-lg font-bold">{t("onboarding.templateTitle")}</h2>
          <p className="mb-5 text-[15px] text-slate-600">{t("onboarding.templateBody")}</p>
          <TemplateEditor templates={await getTemplates(companyId)} />
        </Card>
      )}
      {step === 4 && <Step4 companyId={companyId} />}

      <nav className="flex flex-wrap items-center justify-between gap-3">
        {step > 1 ? (
          <Link href={`/onboarding?step=${step - 1}`} className={buttonClass("ghost")}>
            ← {t("common.prev")}
          </Link>
        ) : (
          <span />
        )}
        {step < 4 ? (
          <div className="flex gap-2">
            {step > 1 && (
              <Link href={`/onboarding?step=${step + 1}`} className={buttonClass("ghost")}>
                {t("common.later")}
              </Link>
            )}
            <Link href={`/onboarding?step=${step + 1}`} className={buttonClass("primary")}>
              {t("common.next")} →
            </Link>
          </div>
        ) : (
          <form action={finishOnboarding}>
            <Button type="submit" size="lg">
              {t("onboarding.finish")}
            </Button>
          </form>
        )}
      </nav>
    </Shell>
  );
}

async function EquipmentStep({ companyId }: { companyId: string }) {
  const rows = await getEquipmentRows(companyId);
  return <EquipmentEditor initial={rows} />;
}

async function Step4({ companyId }: { companyId: string }) {
  const { workers, withPin } = await getWorkers(companyId);
  return (
    <>
      <Card>
        <h2 className="mb-1 text-lg font-bold">{t("onboarding.inviteTitle")}</h2>
        <p className="mb-5 text-[15px] text-slate-600">{t("onboarding.inviteBody")}</p>
        <InvitePanel siteUrl={getSiteUrl()} />
      </Card>
      <Card>
        <h2 className="mb-4 text-lg font-bold">{t("onboarding.workersTitle")}</h2>
        <WorkersPanel workers={workers} withPin={withPin} />
      </Card>
    </>
  );
}

function Shell({ step, children }: { step: number; children: React.ReactNode }) {
  const steps = tList("onboarding.steps");
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <Logo />
        <span className="text-sm font-semibold text-slate-500">{t("onboarding.title")}</span>
      </div>
      <ol className="grid grid-cols-4 gap-2" aria-label="진행 단계">
        {steps.map((label, i) => {
          const n = i + 1;
          const state = n < step ? "done" : n === step ? "now" : "todo";
          return (
            <li key={label} aria-current={state === "now" ? "step" : undefined} className="space-y-1.5">
              <div
                className={cx(
                  "h-2 rounded-full",
                  state === "done" && "bg-brand-500",
                  state === "now" && "bg-brand-600",
                  state === "todo" && "bg-slate-200",
                )}
              />
              <p className={cx("text-sm", state === "now" ? "font-bold text-brand-900" : "text-slate-500")}>
                {n}. {label}
              </p>
            </li>
          );
        })}
      </ol>
      {children}
    </main>
  );
}
