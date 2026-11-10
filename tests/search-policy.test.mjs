import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { searchHeaders } from '../shared/search-policy.mjs';
import { productionAssets } from '../backend/server.mjs';
test('search policy indexes public pages and excludes account entry, tokens and financial downloads', () => {
  for (const origin of [
    'https://nyumba.dev',
    'https://www.nyumba.dev',
    'https://nyumba-rent.mpuugadavis67.workers.dev',
  ]) {
    assert.match(searchHeaders(new URL(origin + '/'))['X-Robots-Tag'], /^index/);
    assert.equal(
      searchHeaders(new URL(origin + '/')).Link,
      '<https://nyumba.dev/>; rel="canonical"',
    );
  }
  for (const path of [
    '/?view=login',
    '/?view=register',
    '/?role=tenant',
    '/?reset_token=private',
    '/?verify_token=private',
    '/?code=private',
    '/api/tenant/history',
    '/downloads/nyumba-android-v0.8.0.apk',
  ])
    assert.match(searchHeaders(new URL(path, 'https://nyumba.dev'))['X-Robots-Tag'], /^noindex/);
  assert.match(
    searchHeaders(new URL('https://nyumba.dev/?utm_source=launch'))['X-Robots-Tag'],
    /^index/,
  );
  const source = readFileSync('index.html', 'utf8');
  const data = JSON.parse(
    source.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1],
  );
  assert.equal(data['@graph'].find((x) => x['@type'] === 'WebSite').url, 'https://nyumba.dev/');
});
test('sitemap and robots are public XML/text and contain only canonical information pages', async () => {
  const server = createServer(productionAssets('public'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const sitemap = await fetch(base + '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get('content-type'), /application\/xml/);
    const xml = await sitemap.text();
    assert.deepEqual(
      [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((x) => x[1]),
      ['https://nyumba.dev/', 'https://nyumba.dev/privacy'],
    );
    const robots = await fetch(base + '/robots.txt');
    assert.equal(robots.status, 200);
    const rules = await robots.text();
    assert.match(rules, /Sitemap: https:\/\/nyumba.dev\/sitemap.xml/);
    assert.ok(rules.includes('Allow: /api/plans$'));
    assert.match(
      (await fetch(base + '/privacy')).headers.get('link'),
      /https:\/\/nyumba.dev\/privacy/,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
