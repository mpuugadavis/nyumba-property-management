export async function hostedChecks(origin, fetcher = fetch) {
  if (!/^https:\/\/[^/?#]+$/.test(origin)) throw new Error('Use the HTTPS Nyumba address');
  const paths = [
    '/api/health',
    '/api/ready',
    '/api/config',
    '/',
    '/api/tenant/history',
    '/api/portfolio',
    '/api/admin/status',
    '/_migration/status',
  ];
  const results = await Promise.allSettled(
    paths.map(async (path) => {
      const r = await fetcher(origin + path, {
        signal: AbortSignal.timeout(10000),
        headers: { 'Cache-Control': 'no-cache' },
      });
      return {
        path,
        status: r.status,
        body: path === '/' ? await r.text() : await r.json().catch(() => null),
      };
    }),
  );
  const responses = Object.fromEntries(
    paths.map((p, i) => [
      p,
      results[i].status === 'fulfilled' ? results[i].value : { status: 0, body: null },
    ]),
  );
  const checks = [];
  const check = (name, passed) => checks.push({ name, passed: Boolean(passed) });
  const health = responses['/api/health'],
    ready = responses['/api/ready'],
    config = responses['/api/config'];
  check('Service responds', health.status === 200 && health.body?.status === 'ok');
  check(
    'Database and deployed interface ready',
    ready.status === 200 && ready.body?.checks?.database && ready.body?.checks?.frontend,
  );
  check('Email recovery configured', config.status === 200 && config.body?.recovery_available);
  check('Account email verification enabled', config.body?.email_verification_required);
  check('Private documents enabled', config.body?.storage_available);
  check(
    'Recent verified backup',
    health.body?.protection?.status === 'healthy' &&
      Number.isFinite(Date.parse(health.body?.protection?.verified_at)) &&
      Date.now() - Date.parse(health.body.protection.verified_at) <= 36 * 3600000,
  );
  check(
    'Branded interface loads',
    responses['/'].status === 200 &&
      responses['/'].body.includes('Nyumba') &&
      responses['/'].body.includes('/assets/'),
  );
  for (const p of ['/api/tenant/history', '/api/portfolio', '/api/admin/status'])
    check('Unauthenticated access blocked: ' + p, responses[p].status === 401);
  check('Migration access closed', responses['/_migration/status'].status === 404);
  return {
    checked_at: new Date().toISOString(),
    origin,
    ready: checks.every((c) => c.passed),
    checks,
  };
}
