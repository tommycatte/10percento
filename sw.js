// 10% — funzionamento senza rete
// Strategia: l'app si apre sempre dalla copia salvata sul dispositivo (subito, anche offline).
// Gli aggiornamenti: il browser controlla solo questo file; quando cambia VERSION scarica tutti i file nuovi.
const VERSION = '10p-v1.9.0';
const SHELL = [
  './', 'index.html', 'style.css', 'config.js', 'manifest.webmanifest',
  'js/app.js',
  'vendor/exceljs.min.js', 'privacy.html',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // un file per volta: se uno manca, gli altri vengono salvati comunque
    await Promise.all(SHELL.map(async url => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res.ok) await cache.put(url, res);
      } catch { /* senza rete: verrà salvato alla prossima occasione */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const cur = await caches.open(VERSION);
    // recupera dalla versione precedente i file che non è riuscito a scaricare
    for (const k of keys) {
      if (k === VERSION) continue;
      const old = await caches.open(k);
      for (const req of await old.keys()) if (!(await cur.match(req))) await cur.put(req, await old.match(req));
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

async function fromNetwork(req, cache) {
  const res = await fetch(req, { cache: 'no-cache' });
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // Google, Drive e il servizio di accesso passano sempre dalla rete
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // aprire l'app = mostrare la pagina principale salvata
    const key = req.mode === 'navigate' && !url.pathname.endsWith('privacy.html') ? 'index.html' : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    if (cached) return cached; // nessun controllo file per file: le novità arrivano con una nuova versione di questo file
    try { return await fromNetwork(req, cache); }
    catch { return new Response('Non disponibile senza connessione', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  })());
});

self.addEventListener('message', e => { if (e.data === 'version') e.source?.postMessage({ version: VERSION }); });
