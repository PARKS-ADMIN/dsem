import { t } from "@/lib/i18n";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#1d3d77" />
        <path d="M7 22V10h4.5l4.5 6 4.5-6H25v12h-3.6v-6.8L16 21.8l-5.4-6.6V22z" fill="#fff" />
      </svg>
      {!compact && <span className="text-lg font-extrabold tracking-tight text-brand-900">{t("app.name")}</span>}
    </div>
  );
}
