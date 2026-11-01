import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudReadiness } from '../cloud/readiness.mjs';
function fixture(options = {}) {
  const requests = [];
  return {
    requests,
    LEDGER: {
      idFromName: (name) => name,
      get: (name) => {
        assert.equal(name, 'nyumba-main');
        return {
          fetch: async (request) => {
            assert.equal(new URL(request.url).pathname, '/api/health');
            assert.equal(request.headers.get('cookie'), null);
            if (options.databaseError) throw Error('private database diagnostic');
            return Response.json({
              status: 'ok',
              service: options.badService ? 'Other' : 'Nyumba',
            });
          },
        };
      },
    },
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        requests.push({ path, method: request.method });
        if (options.hangFrontend) return new Promise(() => {});
        if (options.missing === path) return new Response(null, { status: 404 });
        if (path === '/')
          return new Response(
            options.html ??
              '<!doctype html><script src="/assets/main.js"></script><link href="/assets/main.css">',
            { headers: { 'content-type': 'text/html; charset=utf-8' } },
          );
        return new Response(null, {
          headers: {
            'content-type': path.endsWith('.css') ? 'text/css' : 'application/javascript',
          },
        });
      },
    },
  };
}
const request = (method) =>
  new Request('https://nyumba.example/api/ready', {
    method,
    headers: { cookie: 'private-session' },
  });
test('cloud readiness validates durable storage and deployed website assets without local dist', async () => {
  const env = fixture();
  const response = await cloudReadiness(request('GET'), env);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).checks, { database: true, frontend: true });
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(
    env.requests.filter((r) => r.method === 'HEAD').map((r) => r.path),
    ['/assets/main.js', '/assets/main.css'],
  );
});
test('missing website dependencies and unavailable storage fail closed without leaking diagnostics', async () => {
  for (const options of [
    { missing: '/' },
    { missing: '/assets/main.js' },
    { missing: '/assets/main.css' },
    { databaseError: true },
    { badService: true },
    { html: '<h1>Error</h1>' },
  ]) {
    const response = await cloudReadiness(request('GET'), fixture(options));
    assert.equal(response.status, 503);
    assert.equal((await response.text()).includes('private database'), false);
  }
});
test('readiness accepts HEAD and rejects mutation methods without probing dependencies', async () => {
  const env = fixture();
  const head = await cloudReadiness(request('HEAD'), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const unused = fixture();
  assert.equal((await cloudReadiness(request('POST'), unused)).status, 405);
  assert.equal(unused.requests.length, 0);
});

test('readiness returns not-ready if an asset dependency stalls', async () => {
  const response = await cloudReadiness(request('GET'), fixture({ hangFrontend: true }), 10);
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).checks, { database: true, frontend: false });
});
