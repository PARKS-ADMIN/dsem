// DSEM 서비스 워커 (D-075)
// 화면·데이터는 저장하지 않는다(항상 최신). 인터넷이 끊긴 채 화면을 열 때만 '연결이 끊겼습니다' 화면을 보여 준다.
// 현장 작업 기록의 오프라인 저장은 현장 화면이 따로(IndexedDB) 한다.
const CACHE = "dsem-offline-v1";
const OFFLINE_URL = "/offline";

// 끊김 화면과 그 화면의 글꼴·색(스타일 파일)을 미리 저장한다
async function saveOfflinePage() {
  const cache = await caches.open(CACHE);
  const res = await fetch(new Request(OFFLINE_URL, { cache: "reload" }));
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(OFFLINE_URL, res);
  const css = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((m) => m[1]);
  await Promise.all(css.map((href) => cache.add(href).catch(() => undefined)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(saveOfflinePage().catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
  } else if (req.destination === "style") {
    // 스타일은 늘 새로 받고, 끊겼을 때만 저장본
    event.respondWith(fetch(req).catch(() => caches.match(req).then((r) => r || Response.error())));
  }
});
