import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: t("auth.resetTitle") };

export default function ResetPage() {
  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">{t("auth.resetTitle")}</h1>
      <p className="mb-6 text-[15px] text-slate-600">{t("auth.resetBody")}</p>
      <ResetForm />
    </>
  );
}
