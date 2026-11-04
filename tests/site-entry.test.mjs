import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { shouldShowLanding, isNyumbaAndroid } from '../src/site-entry.ts';
import { productionAssets } from '../backend/server.mjs';
import { APK_PATH } from '../cloud/public-downloads.mjs';

test('website landing is bypassed by the real Android agent and all account-entry links', () => {
  const browser = 'Mozilla/5.0 Chrome Android Mobile';
  assert.equal(shouldShowLanding(browser, ''), true);
  assert.equal(
    shouldShowLanding(browser, '', true),
    false,
    'cached offline root opens the workspace instead of marketing',
  );
  assert.equal(shouldShowLanding(browser, '?utm_source=whatsapp'), true);
  for (const query of [
    '?view=login',
    '?view=register',
    '?view=login&role=tenant',
    '?reset_token=code',
    '?verify_token=code',
  ])
    assert.equal(shouldShowLanding(browser, query), false, query);
  const android = browser + ' NyumbaAndroid/1 SharedWebsite/0.7';
  assert.equal(isNyumbaAndroid(android), true);
  assert.equal(isNyumbaAndroid(browser), false);
  assert.equal(shouldShowLanding(android, ''), false);
});

test('public APK is verified by its release hash and served as an attachment while unknown paths stay closed', async () => {
  const release = JSON.parse(
    readFileSync(new URL('../public/downloads/nyumba-android-v0.8.0.json', import.meta.url)),
  );
  const bytes = readFileSync(new URL('../public' + APK_PATH, import.meta.url));
  assert.equal(bytes.length, release.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), release.sha256);
  assert.equal(release.package, 'ug.nyumba.mobile');
  const server = createServer(productionAssets('public'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const response = await fetch(base + APK_PATH);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(
      response.headers.get('content-disposition'),
      /^attachment; filename="Nyumba-Android-v0.8.0.apk"$/,
    );
    assert.equal(
      createHash('sha256')
        .update(Buffer.from(await response.arrayBuffer()))
        .digest('hex'),
      release.sha256,
    );
    assert.equal((await fetch(base + APK_PATH, { method: 'HEAD' })).status, 200);
    const legacy = await fetch(base + '/downloads/nyumba-android-v0.7.0.apk');
    assert.equal(legacy.status, 200);
    assert.match(legacy.headers.get('content-disposition'), /v0\.7\.0\.apk/);
    assert.equal((await fetch(base + '/downloads/nyumba-android-v0.8.0.json')).status, 200);
    for (const path of [
      '/downloads/private.apk',
      '/android-app/work/signing/release.jks',
      '/.env',
      '/backend/server.mjs',
    ])
      assert.equal((await fetch(base + path)).status, 404, path);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
