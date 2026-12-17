// RAFAZAS - service worker: permite instalar o jogo e jogar sem internet.
// Ao publicar uma versão nova do jogo, aumente o número abaixo (v2 -> v3 ...).
const CACHE = 'rafazas-v2';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html', './rafazas.js', './css/style.css'])));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(nomes => Promise.all(nomes.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Página e código: busca a versão nova na internet primeiro (cai para a cópia guardada sem internet).
// Imagens: usa a cópia guardada (mais rápido).
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const url = new URL(e.request.url);
  const codigo = !url.pathname.includes('/img/');
  e.respondWith(caches.open(CACHE).then(async cache => {
    if (codigo) {
      try {
        const resp = await fetch(e.request, { cache: 'no-cache' });
        if (resp && resp.ok) cache.put(e.request, resp.clone());
        return resp;
      } catch (err) {
        return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
      }
    }
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    if (guardado) return guardado;
    const resp = await fetch(e.request);
    if (resp && resp.ok) cache.put(e.request, resp.clone());
    return resp;
  }));
});
