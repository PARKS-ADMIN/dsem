"use client";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { t } from "@/lib/i18n";

/** [연동 코드 복사] */
export function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass("secondary")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? t("common.copied") : t("equipment.copyCode")}
    </button>
  );
}
