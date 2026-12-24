// 由 vite.config.ts 於每次 build 自動替換為唯一時間戳版號，觸發 PWA 新版本偵測
const APP_VERSION = '__APP_VERSION__';
const CACHE_NAME = `childhood-pinball-${APP_VERSION}`;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  // 新版 SW 安裝完成後先進入 waiting 狀態，等使用者點擊「立即更新」才切換，避免中斷正在打的局
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// 接收前端「立即更新」指令，立刻接管並觸發頁面重整套用新版
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Network-First：有網路一律抓最新版，離線時自動回退至快取
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/@') || url.pathname.includes('__vite')) return;
  // sw.js 本身不進快取，確保每次檢查更新都向伺服器比對最新版本
  if (url.pathname.endsWith('/sw.js') || url.pathname === '/sw.js') return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
