import { AppBanners } from "@/components/app-banners";
import { t } from "@/lib/i18n";

/** 현장 화면 공통: 태블릿을 하루 종일 켜 두므로 새 버전·끊김 배너를 위에 (D-076) */
export default function ShopLayout({ children }: LayoutProps<"/shop">) {
  return (
    <>
      <AppBanners offlineText={t("pwa.offlineBanner")} newVersionText={t("pwa.newVersion")} reloadLabel={t("pwa.reload")} />
      {children}
    </>
  );
}
