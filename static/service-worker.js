const CACHE_NAME = 'happy-family-resort-offline-v18';
const DB_NAME = 'happy-family-resort-offline';
const DB_VERSION = 1;
const REQUEST_STORE = 'outbox';
const PRECACHE_URLS = [
  '/static/css/style.css',
  '/static/js/theme.js',
  '/static/js/pwa.js',
  '/static/js/offline-sync.js',
  '/static/manifest.webmanifest',
  '/static/customer-manifest.webmanifest',
  '/static/icons/icon-192-no-yellow.png',
  '/static/icons/icon-512-no-yellow.png',
  '/static/icons/icon-maskable-512-no-yellow.png'
];
const EXCLUDED_QUEUE_PATHS = new Set(['/login', '/logout']);

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(REQUEST_STORE)) db.createObjectStore(REQUEST_STORE, { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function addToOutbox(item) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(REQUEST_STORE, 'readwrite');
    tx.objectStore(REQUEST_STORE).add(item);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function getOutbox() {
  const db = await openDatabase();
  const items = await new Promise((resolve, reject) => {
    const tx = db.transaction(REQUEST_STORE, 'readonly');
    const request = tx.objectStore(REQUEST_STORE).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

async function removeFromOutbox(id) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(REQUEST_STORE, 'readwrite');
    tx.objectStore(REQUEST_STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function outboxCount() {
  const db = await openDatabase();
  const count = await new Promise((resolve, reject) => {
    const tx = db.transaction(REQUEST_STORE, 'readonly');
    const request = tx.objectStore(REQUEST_STORE).count();
    request.onsuccess = () => resolve(request.result || 0);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return count;
}

async function notifyClients(extra = {}) {
  const count = await outboxCount().catch(() => 0);
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach((client) => client.postMessage({ type: 'SYNC_STATUS', pending: count, ...extra }));
}

async function queueRequest(request) {
  const body = await request.clone().text();
  const headers = {};
  request.headers.forEach((value, key) => { headers[key] = value; });
  await addToOutbox({ url: request.url, method: request.method, headers, body, credentials: 'include', createdAt: Date.now() });
  await notifyClients({ state: 'queued' });
  try { await self.registration.sync.register('happy-family-resort-sync'); } catch (_) { /* online event is the fallback */ }
}

async function replayOutbox() {
  const items = await getOutbox();
  let synced = 0;
  for (const item of items) {
    try {
      const response = await fetch(item.url, { method: item.method, headers: item.headers, body: item.body, credentials: item.credentials || 'include', redirect: 'follow' });
      if (response.ok || (response.status >= 300 && response.status < 400)) {
        await removeFromOutbox(item.id);
        synced += 1;
      } else if (response.status === 401 || response.status === 403) {
        await notifyClients({ state: 'auth-required', failed: true });
        break;
      } else {
        await notifyClients({ state: 'server-error', failed: true });
        break;
      }
    } catch (_) {
      break;
    }
  }
  await notifyClients({ state: synced ? 'synced' : (items.length ? 'pending' : 'idle'), synced });
  return synced;
}

const offlineFallback = () => new Response(
  '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>غير متصل</title><body style="font-family:Tahoma,Arial,sans-serif;background:#fff9e5;color:#203329;padding:2rem;text-align:center"><h1>لا يوجد اتصال بالإنترنت</h1><p>تم حفظ أي تغيير أرسلته في هذا الجهاز، وسيُزامن تلقائيًا عند عودة الاتصال.</p><button onclick="history.back()">العودة</button></body></html>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('happy-family-resort-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
      .then(() => notifyClients())
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'happy-family-resort-sync') event.waitUntil(replayOutbox());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SYNC_NOW') event.waitUntil(replayOutbox());
  if (event.data?.type === 'GET_SYNC_STATUS') event.waitUntil(notifyClients());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method !== 'GET') {
    if (request.method === 'POST' && !EXCLUDED_QUEUE_PATHS.has(url.pathname)) {
      event.respondWith(
        fetch(request.clone()).catch(async () => {
          await queueRequest(request);
          return new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>تم الحفظ محليًا</title><body style="font-family:Tahoma,Arial,sans-serif;padding:2rem;text-align:center"><h1>تم الحفظ على الجهاز</h1><p>سيُرسل التغيير إلى الخادم تلقائيًا عند عودة الإنترنت.</p><button onclick="history.back()">العودة</button></body></html>', { status: 202, headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Offline-Queued': '1' } });
        })
      );
    }
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || offlineFallback()))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
      return response;
    }))
  );
});
