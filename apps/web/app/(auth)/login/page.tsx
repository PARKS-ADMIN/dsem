import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/lib/i18n";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: t("auth.login") };

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">{t("auth.login")}</h1>
      <Suspense>
        <LoginForm />
      </Suspense>
    </>
  );
}
