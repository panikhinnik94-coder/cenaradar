/* Фоновый обработчик: сайт открывается без интернета, а отслеживаемые цены проверяются, даже когда он закрыт. */
importScripts('__CORE__');
const CACHE = 'cenaradar-__VERSION__';
const KEEP = __KEEP__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(KEEP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('cenaradar-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Страницы и данные берем из сети, чтобы цены были свежими; копия нужна, если сети нет.
// Файлы из assets с отпечатком в имени не меняются, для них сначала копия.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const asset = /\/assets\//.test(url.pathname);
  const save = (r) => { if (r.ok && !/\.db$/.test(url.pathname)) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)); } return r; };
  const cached = () => caches.match(url.pathname).then((r) => r || caches.match(url.pathname.replace(/\/$/, '/index.html')));
  if (asset) { e.respondWith(cached().then((r) => r || fetch(e.request).then(save))); return; }
  e.respondWith(fetch(e.request).then(save).catch(() => cached().then((r) => r || (e.request.mode === 'navigate' ? caches.match(new URL('offline.html', registration.scope).pathname) : Response.error()))));
});

// ---- Проверка цен в фоне ----
const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('cenaradar', 1);
  r.onupgradeneeded = () => r.transaction.abort();                    // сайт еще не открывали: проверять нечего
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
});
const ask = (db, store, mode, fn) => new Promise((resolve, reject) => {
  const tx = db.transaction(store, mode), q = fn(tx.objectStore(store));
  tx.oncomplete = () => resolve(q && q.result); tx.onerror = () => reject(tx.error);
});
const money = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0₸';

const check = async () => {
  const db = await open(), words = await ask(db, 'meta', 'readonly', (s) => s.get('worker')), id = await ask(db, 'meta', 'readonly', (s) => s.get('current'));
  const rec = id && await ask(db, 'profiles', 'readonly', (s) => s.get(id));
  if (!rec || !rec.data || !words || !(rec.data.settings || {}).notify) return;   // профиль под паролем в фоне не прочитать
  const data = await (await fetch('data/data.json', { cache: 'no-store' })).json();
  const D = CR.dataset(data), profile = CR.cleanProfile(rec.data), fresh = CR.findAlerts(D, profile);
  if (!fresh.length) return;
  profile.inbox = fresh.map((m) => Object.assign({ read: false }, m)).concat(profile.inbox).slice(0, 100);
  profile.alertsAt = D.now;
  await ask(db, 'profiles', 'readwrite', (s) => s.put(Object.assign({}, rec, { data: profile, updated: Date.now() })));
  const page = (pid) => new URL((words.lang === 'ru' ? '' : words.lang + '/') + (pid ? 'p/' + pid + '.html' : 'watch.html#inbox'), registration.scope).href;
  if (fresh.length > 3) return registration.showNotification(words.name, { body: words.many, icon: 'assets/img/icon-192.png', data: { url: page() } });
  await Promise.all(fresh.map((m) => {
    const vars = { title: (D.product[m.product] || {}).title, shop: D.shop[m.shop] ? (words.lang === 'ru' && D.shop[m.shop].name_in) || D.shop[m.shop].name : '', price: money(m.price), was: m.was ? money(m.was) : '' };
    return registration.showNotification(words.name, { body: words[m.kind].replace(/\{(\w+)\}/g, (x, k) => vars[k] || ''), tag: m.id, icon: 'assets/img/icon-192.png', data: { url: page(m.product) } });
  }));
};
self.addEventListener('periodicsync', (e) => { if (e.tag === 'prices') e.waitUntil(check()); });
self.addEventListener('message', (e) => { if (e.data === 'check') e.waitUntil(check()); });
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data || {}).url || registration.scope;
  e.waitUntil(clients.matchAll({ type: 'window' }).then((all) => { const same = all.find((c) => c.url === url); return same ? same.focus() : clients.openWindow(url); }));
});
