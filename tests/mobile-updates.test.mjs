import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash, verify, X509Certificate } from 'node:crypto';
import { mobileUpdateResponse } from '../cloud/mobile-updates.mjs';
import { nativeFingerprint } from '../scripts/mobile-runtime.mjs';
const request = (runtime, headers = {}) =>
  new Request('https://nyumba.example/mobile-updates/manifest', {
    headers: {
      'expo-platform': 'android',
      'expo-protocol-version': '1',
      'expo-runtime-version': runtime,
      accept: 'application/expo+json, application/json, multipart/mixed',
      ...headers,
    },
  });
test('mobile updates reject incompatible requests and never cross native runtimes', async () => {
  const releases = { current: { manifest: '{"runtimeVersion":"current"}', signature: 'signed' } };
  assert.equal(mobileUpdateResponse(request('different'), releases).status, 204);
  assert.equal(mobileUpdateResponse(request('__proto__'), releases).status, 204);
  assert.equal(
    mobileUpdateResponse(request('current', { 'expo-platform': 'ios' }), releases).status,
    400,
  );
  assert.equal(
    mobileUpdateResponse(request('current', { 'expo-protocol-version': '0' }), releases).status,
    406,
  );
  assert.equal(
    mobileUpdateResponse(request('current', { accept: 'text/html' }), releases).status,
    406,
  );
  const response = mobileUpdateResponse(request('current'), releases);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), releases.current.manifest);
  assert.match(response.headers.get('expo-signature'), /keyid="nyumba-main"/);
  assert.match(response.headers.get('cache-control'), /no-store/);
});
test('published updates have trusted signatures and every immutable asset matches its hash', () => {
  const releases = JSON.parse(
    fs.readFileSync(new URL('../cloud/mobile-releases.json', import.meta.url)),
  );
  assert.ok(Object.keys(releases).length, 'Package a release before running this acceptance check');
  const certificate = new X509Certificate(
    fs.readFileSync(new URL('../mobile/certs/certificate.pem', import.meta.url)),
  );
  for (const release of Object.values(releases)) {
    const signature = Buffer.from(release.signature, 'base64');
    assert.ok(
      verify('RSA-SHA256', Buffer.from(release.manifest), certificate.publicKey, signature),
    );
    assert.equal(
      verify('RSA-SHA256', Buffer.from(release.manifest + ' '), certificate.publicKey, signature),
      false,
    );
    const manifest = JSON.parse(release.manifest);
    for (const asset of [manifest.launchAsset, ...manifest.assets]) {
      const url = new URL(asset.url);
      assert.equal(url.origin, 'https://nyumba-rent.mpuugadavis67.workers.dev');
      assert.match(url.pathname, /^\/mobile-updates\/assets\/[a-f0-9]{64}\.[a-z0-9]+$/);
      const bytes = fs.readFileSync(new URL('../public' + url.pathname, import.meta.url));
      assert.equal(createHash('sha256').update(bytes).digest('base64url'), asset.hash);
    }
  }
});
test('online publishing baseline matches the APK native configuration', () => {
  const mobile = new URL('../mobile/', import.meta.url);
  const baseline = JSON.parse(fs.readFileSync(new URL('native-runtime.json', mobile)));
  const config = JSON.parse(fs.readFileSync(new URL('app.json', mobile))).expo;
  assert.equal(baseline.runtimeVersion, config.runtimeVersion);
  assert.equal(baseline.fingerprint, nativeFingerprint(fileURLToPath(mobile)));
});

test('native compatibility ignores checkout line endings but detects native permission changes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nyumba-runtime-'));
  try {
    fs.mkdirSync(path.join(directory, 'assets/fonts'), { recursive: true });
    fs.mkdirSync(path.join(directory, 'certs'));
    const config = { expo: { version: '1.0.0', android: { versionCode: 1 } } };
    fs.writeFileSync(path.join(directory, 'app.json'), JSON.stringify(config));
    fs.writeFileSync(path.join(directory, 'assets/icon.png'), Buffer.from([1, 2, 3]));
    for (const file of [
      'package-lock.json',
      'app.config.js',
      'certs/certificate.pem',
      'assets/fonts/OFL.txt',
    ])
      fs.writeFileSync(path.join(directory, file), 'first\nsecond\n');
    const original = nativeFingerprint(directory);
    for (const file of [
      'package-lock.json',
      'app.config.js',
      'certs/certificate.pem',
      'assets/fonts/OFL.txt',
    ])
      fs.writeFileSync(path.join(directory, file), 'first\r\nsecond\r\n');
    assert.equal(nativeFingerprint(directory), original);
    config.expo.android.permissions = ['CAMERA'];
    fs.writeFileSync(path.join(directory, 'app.json'), JSON.stringify(config));
    assert.notEqual(nativeFingerprint(directory), original);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
