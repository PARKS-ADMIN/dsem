/** 인쇄 전용 화면 (메뉴 없음, A4) — S34 작업지시서, S44 작업일보 */
export default function PrintLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-full bg-slate-100 print:bg-white">{children}</div>;
}
