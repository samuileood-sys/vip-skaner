// ВИП Скенер: работи и без интернет (екраните). Заявките към сървъра (Google) не минават оттук.
const VERSION = '1.4.0';
const CACHE = 'vip-skaner-' + VERSION;
const SHELL = ['./', './index.html', './app.js', './sfx.js', './style.css', './manifest.webmanifest',
  './lib/zxing-reader.js', './lib/zxing_reader.wasm',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-64.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload': не от кеша на браузъра (GitHub Pages го пази 10 мин), иначе новата версия може да вземе стария app.js
  // 1.4.0: страницата и кодът трябва да са от тази версия; ако сайтът още дава стар файл, новата версия не се слага (опитва при следващото отваряне)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))
    .then(() => Promise.all(['./', './index.html', './app.js'].map((u) => c.match(u).then((r) => r.text()))))
    .then((t) => { if (!t[0].includes(`data-v="${VERSION}"`) || !t[1].includes(`data-v="${VERSION}"`) || !t[2].includes(`VERSION = '${VERSION}'`)) throw new Error('смесени версии'); }))
    .then(() => self.skipWaiting(), (err) => caches.delete(CACHE).then(() => { throw err; })));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'vip-drw').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // сървърът: направо
  if (e.request.mode === 'navigate') {
    // 1.4.0: страницата е от същата версия като кода (досега идваше от мрежата и можеше да е от друга версия → празен екран).
    // Новата версия идва с новия sw.js: слага се цялата наведнъж и приложението се презарежда само.
    e.respondWith(caches.open(CACHE).then((c) => c.match('./index.html')).then((m) => m || fetch(e.request), () => fetch(e.request)));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((m) => m || fetch(e.request), () => fetch(e.request)));
});
