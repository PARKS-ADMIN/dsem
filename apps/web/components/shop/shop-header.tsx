import type { ReactNode } from "react";
import { UserRound } from "lucide-react";
import { Logo } from "@/components/logo";

/** 현장 화면 윗줄: 회사·단말 이름, 지금 작업자, 오른쪽 버튼 */
export function ShopHeader({
  company,
  device,
  worker,
  action,
}: {
  company: string;
  device?: string | null;
  worker?: string;
  action?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-2">
        <Logo compact />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-slate-800">{company}</div>
          {device && <div className="truncate text-xs text-slate-500">{device}</div>}
        </div>
        {worker && (
          <div className="flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-[15px] font-bold text-brand-700" data-testid="shop-worker">
            <UserRound className="h-4 w-4" aria-hidden />
            {worker}
          </div>
        )}
        {action}
      </div>
    </header>
  );
}
