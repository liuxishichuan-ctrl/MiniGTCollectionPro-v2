// MINI GT Collection Pro の Service Worker（ビルド時に一覧と版が埋め込まれる。vite.config.ts 参照）
// - アプリのファイル（HTML・JS・CSS・アイコン）を最初に全部キャッシュし、オフラインでも起動できるようにする
// - 新しい版が出たら古いキャッシュを消す（ユーザーのデータは IndexedDB にあり、ここでは触らない）
// - 他のサイト（商品画像など）への通信はキャッシュしない
const VERSION = __VERSION__;
const CACHE = `minigt-app-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("minigt-app-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 画面の読み込み：まずネットワーク、つながらなければキャッシュの index.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match("./index.html", { ignoreSearch: true, ignoreVary: true })),
    );
    return;
  }

  // ファイル：キャッシュにあればそれを使う（ファイル名に版が入っているので古くならない）
  // ignoreVary：サーバーが Vary: Origin などを付けていても、同じファイルならキャッシュを使う
  event.respondWith(
    caches.match(req.url, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)),
  );
});
