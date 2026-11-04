const SHELL = 'nyumba-offline-shell-v1';
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'PREPARE') return;
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL),
          response = await fetch('/', { cache: 'reload' });
        if (!response.ok) throw Error('The interface could not be downloaded.');
        const html = await response.clone().text(),
          assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g)].map(
            (m) => m[1],
          );
        if (assets.length < 2) throw Error('The offline interface is incomplete.');
        const fonts = [
          'NyumbaManrope400',
          'NyumbaManrope500',
          'NyumbaManrope600',
          'NyumbaManrope700',
          'NyumbaManrope800',
          'NyumbaDM400',
          'NyumbaDM500',
          'NyumbaDM600',
          'NyumbaDM700',
        ].map((n) => '/assets/fonts/' + n + '.ttf');
        await cache.addAll([...assets, ...fonts, '/favicon.svg']);
        await cache.put('/', response);
        event.ports[0]?.postMessage({ ok: true });
      } catch (error) {
        event.ports[0]?.postMessage({ ok: false, error: error.message });
      }
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return;
  if (request.mode === 'navigate' && url.pathname === '/')
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) return response;
          throw Error('Offline');
        } catch {
          const cached = await caches.match('/', { cacheName: SHELL });
          if (!cached) return Response.error();
          const headers = new Headers(cached.headers);
          headers.delete('Content-Length');
          headers.delete('Content-Encoding');
          return new Response(
            (await cached.text()).replace(
              /<head>/i,
              '<head><meta name="nyumba-offline-shell" content="true">',
            ),
            { status: 200, headers },
          );
        }
      })(),
    );
  else if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg')
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          return response.ok
            ? response
            : (await caches.match(request, { cacheName: SHELL })) || response;
        } catch {
          return (await caches.match(request, { cacheName: SHELL })) || Response.error();
        }
      })(),
    );
});
