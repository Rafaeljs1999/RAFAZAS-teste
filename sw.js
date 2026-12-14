// RAFAZAS - service worker: permite instalar o jogo e jogar sem internet.
// Ao publicar uma versão nova do jogo, aumente o número abaixo (v1 -> v2 ...).
const CACHE = 'rafazas-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html', './rafazas.js', './css/style.css'])));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(nomes => Promise.all(nomes.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Usa a cópia guardada na hora (rápido e funciona offline) e atualiza em segundo plano.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    const rede = fetch(e.request).then(resp => {
      if (resp && resp.ok) cache.put(e.request, resp.clone());
      return resp;
    }).catch(() => guardado);
    return guardado || rede;
  }));
});
