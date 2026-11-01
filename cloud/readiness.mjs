// Cloudflare serves frontend files through ASSETS, not a Node filesystem path.
// This is a read-only dependency probe; it does not inspect tenant records.
export async function cloudReadiness(request, env, timeoutMs = 5000) {
  const headers = { 'cache-control': 'no-store', 'content-type': 'application/json' };
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
  const origin = new URL(request.url).origin;
  const checks = { database: false, frontend: false };
  const controller = new AbortController();
  let timer;
  const database = async () => {
    const ledger = env.LEDGER.get(env.LEDGER.idFromName('nyumba-main'));
    const response = await ledger.fetch(
      new Request(origin + '/api/health', { signal: controller.signal }),
    );
    if (!response.ok) return;
    const health = await response.json();
    checks.database = health.status === 'ok' && health.service === 'Nyumba';
  };
  const frontend = async () => {
    const response = await env.ASSETS.fetch(
      new Request(origin + '/', { signal: controller.signal }),
    );
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return;
    const html = await response.text();
    const files = [
      ...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map((m) => m[1])),
    ];
    if (
      !files.length ||
      files.length > 8 ||
      !files.some((f) => f.endsWith('.js')) ||
      files.some((f) => !/^\/assets\/[\w.-]+\.(js|css)$/.test(f))
    )
      return;
    const results = await Promise.all(
      files.map((file) =>
        env.ASSETS.fetch(new Request(origin + file, { method: 'HEAD', signal: controller.signal })),
      ),
    );
    checks.frontend = results.every((r) => r.ok);
  };
  try {
    await Promise.race([
      Promise.allSettled([database(), frontend()]),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const ready = checks.database && checks.frontend;
  return new Response(
    request.method === 'HEAD'
      ? null
      : JSON.stringify({
          status: ready ? 'ok' : 'not-ready',
          service: 'Nyumba',
          checks,
        }),
    { status: ready ? 200 : 503, headers },
  );
}
