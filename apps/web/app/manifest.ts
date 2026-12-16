import type { MetadataRoute } from "next";
import { t } from "@/lib/i18n";

/** PWA: 폰·태블릿 홈 화면에 설치 (PRD 12장 설치) */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: t("pwa.name"),
    short_name: t("app.name"),
    description: t("app.tagline"),
    lang: "ko",
    start_url: "/open",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#1d3d77",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
