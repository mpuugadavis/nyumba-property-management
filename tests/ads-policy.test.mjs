import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { productionAssets } from '../backend/server.mjs';
import { canShowAdSense } from '../src/ads-policy.ts';
test('AdSense requires an online Free landlord and excludes existing Android WebViews', () => {
  const free = { name: 'Nyumba Free', ad_free: false, ads_eligible: true };
  assert.equal(canShowAdSense(free, 'Chrome Android', true), true);
  for (const name of ['Nyumba Plus', 'Nyumba Pro', 'Nyumba Lifetime', 'Unknown'])
    assert.equal(canShowAdSense({ ...free, name }, 'Chrome', true), false);
  for (const account of [null, {}, { ...free, ad_free: true }, { ...free, ads_eligible: false }])
    assert.equal(canShowAdSense(account, 'Chrome', true), false);
  assert.equal(canShowAdSense(free, 'Chrome NyumbaAndroid/1 SharedWebsite/0.8', true), false);
  assert.equal(canShowAdSense(free, 'Chrome', false), false);
});

test('public ad verification and both privacy addresses are served without exposing source', async () => {
  const server = createServer(productionAssets('public'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const ads = await fetch(base + '/ads.txt');
    assert.equal(ads.status, 200);
    assert.match(ads.headers.get('content-type'), /^text\/plain/);
    assert.equal(
      (await ads.text()).trim(),
      'google.com, pub-7160254651478679, DIRECT, f08c47fec0942fa0',
    );
    for (const path of ['/privacy', '/privacy.html']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /Advertising and cookies/);
      assert.doesNotMatch(html, /<script/i);
    }
    assert.equal((await fetch(base + '/shared/ads-csp.mjs')).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
