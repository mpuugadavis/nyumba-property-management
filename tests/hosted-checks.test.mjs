import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedChecks } from '../scripts/hosted-checks.mjs';
test('hosted readiness checks service dependencies and denied private routes without signing in', async () => {
  const fake = async (url) => {
    const p = new URL(url).pathname;
    if (p === '/')
      return new Response('<title>Nyumba</title><script src="/assets/main.js"></script>');
    const values = {
      '/api/health': {
        status: 'ok',
        protection: { status: 'healthy', verified_at: new Date().toISOString() },
      },
      '/api/ready': { checks: { database: true, frontend: true } },
      '/api/config': {
        recovery_available: true,
        email_verification_required: true,
        storage_available: true,
      },
    };
    return Response.json(values[p] || { error: 'Sign in required' }, {
      status: values[p] ? 200 : p.startsWith('/_migration') ? 404 : 401,
    });
  };
  assert.equal((await hostedChecks('https://nyumba.example', fake)).ready, true);
  const exposed = await hostedChecks('https://nyumba.example', async (url) =>
    url.endsWith('/api/portfolio') ? Response.json({}) : fake(url),
  );
  assert.equal(exposed.ready, false);
  const unprotected = await hostedChecks('https://nyumba.example', async (url) =>
    url.endsWith('/api/health')
      ? Response.json({ status: 'ok', protection: { status: 'stale' } })
      : fake(url),
  );
  assert.equal(unprotected.ready, false);
  const unavailable = await hostedChecks('https://nyumba.example', async () => {
    throw Error('offline');
  });
  assert.equal(unavailable.ready, false);
  await assert.rejects(hostedChecks('http://nyumba.example', fake), /HTTPS/);
});
