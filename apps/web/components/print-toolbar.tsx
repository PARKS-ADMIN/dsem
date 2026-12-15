"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui";
import { t } from "@/lib/i18n";

/** 인쇄 화면 위 버튼줄 (인쇄할 때는 숨김). PDF 는 인쇄 창에서 'PDF로 저장' 을 고른다 */
export function PrintToolbar({ title }: { title: string }) {
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 print:hidden">
      <h1 className="flex-1 font-bold">{title}</h1>
      <span className="text-sm text-slate-500">{t("print.pdfHelp")}</span>
      <Button type="button" onClick={() => window.print()}>
        <Printer className="h-4 w-4" /> {t("print.print")}
      </Button>
    </div>
  );
}
