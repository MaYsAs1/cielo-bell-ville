/**
 * Service worker: guarda los archivos de la página para que abra sin conexión, y muestra los avisos.
 * Es una plantilla: herramientas/cascara.ts completa la versión y la lista, y la deja en dist/sw.js.
 * Los datos del tiempo NO pasan por acá: la última copia la guarda la página en IndexedDB, con su hora.
 */
const VERSION = '__VERSION__';
const ARCHIVOS = ['__ARCHIVOS__'];
/** Dónde vive la página: / o una subcarpeta */
const BASE = '__BASE__';
const PREFIJO = 'cascara-';
const CACHE = PREFIJO + VERSION;
/** Con señal mala, después de esto se abre la copia */
const ESPERA_MS = 4000;

self.addEventListener('install', (e) => {
  // `reload`: que no entre una copia vieja del caché del navegador
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIJO) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Lo pide src/app/pwa.ts cuando recargar no molesta
self.addEventListener('message', (e) => { if (e.data === 'activar') self.skipWaiting(); });

/** La red primero, así nunca queda clavada una versión vieja; si no responde a tiempo, la copia. */
async function abrirPagina(pedido) {
  const red = fetch(pedido);
  red.catch(() => {});
  const demora = new Promise((_, mal) => setTimeout(mal, ESPERA_MS));
  try {
    const r = await Promise.race([red, demora]);
    if (r.status < 500) return r;
  } catch { /* sin conexión o demasiado lenta */ }
  return (await (await caches.open(CACHE)).match(BASE)) ?? red;
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // Otras páginas y /api/: directo a la red, sin guardar nada
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith(`${BASE}api/`)) return;
  if (e.request.mode === 'navigate') {
    // Todas las secciones son la misma página: sin conexión, cualquiera abre con la copia
    if (u.pathname.startsWith(BASE) && !/\.(?!html$)[a-z0-9]+$/i.test(u.pathname)) e.respondWith(abrirPagina(e.request));
    return;
  }
  // El mapa: se guarda la primera vez que se usa. El nombre cambia si cambia el contenido
  if (u.pathname.startsWith(`${BASE}assets/aparte/`)) return e.respondWith((async () => {
    const c = await caches.open(CACHE), hay = await c.match(u.pathname);
    if (hay) return hay;
    const r = await fetch(e.request);
    if (r.ok) e.waitUntil(c.put(u.pathname, r.clone()).catch(() => {}));
    return r;
  })());
  if (!ARCHIVOS.includes(u.pathname)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(u.pathname)).then((r) => r ?? fetch(e.request)));
});

// Tocar un aviso trae la página al frente
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [c] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!c) return void (await self.clients.openWindow(`${BASE}tormentas/`));
    c.postMessage('tormentas');
    await c.focus();
  })());
});
