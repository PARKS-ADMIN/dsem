import { Logo } from "@/components/logo";
import { t } from "@/lib/i18n";

export default function SetupNeededPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6">
      <Logo />
      <h1 className="text-2xl font-bold">{t("setup.title")}</h1>
      <p className="text-[15px] leading-relaxed text-slate-700">{t("setup.body")}</p>
    </main>
  );
}
