// ВИП Скенер: работи и без интернет (екраните). Заявките към сървъра (Google) не минават оттук.
const VERSION = '1.3.0';
const CACHE = 'vip-skaner-' + VERSION;
const SHELL = ['./', './index.html', './app.js', './sfx.js', './style.css', './manifest.webmanifest',
  './lib/zxing-reader.js', './lib/zxing_reader.wasm',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-64.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload': не от кеша на браузъра (GitHub Pages го пази 10 мин), иначе новата версия може да вземе стария app.js
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'vip-drw').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // сървърът: направо
  if (e.request.mode === 'navigate') {
    // страницата: първо от мрежата (за обновления), до 3 сек; иначе от телефона
    e.respondWith(Promise.race([
      fetch(e.request).then((r) => {
        if (!r.ok) return caches.match('./index.html').then((m) => m || r);   // страница с грешка (сайтът пада): не се пази, остава старата
        const cp = r.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); return r;
      }),
      new Promise((res) => setTimeout(() => caches.match('./index.html').then((m) => m && res(m)), 3000)),
    ]).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((m) => m || fetch(e.request)));
});
