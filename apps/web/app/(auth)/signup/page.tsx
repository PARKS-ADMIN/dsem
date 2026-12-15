import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/lib/i18n";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: t("auth.signupTitle") };

export default function SignupPage() {
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">{t("auth.signupTitle")}</h1>
      <Suspense>
        <SignupForm />
      </Suspense>
    </>
  );
}
