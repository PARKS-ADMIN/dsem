import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/lib/i18n";
import { VerifyNotice } from "./verify-notice";

export const metadata: Metadata = { title: t("auth.verifyTitle") };

export default function VerifyPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">{t("auth.verifyTitle")}</h1>
      <Suspense>
        <VerifyNotice />
      </Suspense>
    </>
  );
}
