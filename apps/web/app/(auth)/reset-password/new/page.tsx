import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = { title: t("auth.newPwTitle") };

export default function NewPasswordPage() {
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">{t("auth.newPwTitle")}</h1>
      <NewPasswordForm />
    </>
  );
}
