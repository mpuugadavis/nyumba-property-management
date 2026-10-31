// Run after `expo export --platform android --output-dir work/ota-export` in mobile.
// This prepares a signed immutable release. Deployment is a separate explicit step.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID, sign, verify, X509Certificate } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { nativeFingerprint } from './mobile-runtime.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mobile = path.join(root, 'mobile');
const config = JSON.parse(fs.readFileSync(path.join(mobile, 'app.json'))).expo;
const baselineFile = path.join(mobile, 'native-runtime.json');
const fingerprint = nativeFingerprint(mobile);
if (process.argv.includes('--seal-runtime')) {
  fs.writeFileSync(
    baselineFile,
    JSON.stringify({ runtimeVersion: config.runtimeVersion, fingerprint }, null, 2) + '\n',
  );
  console.log('Native runtime recorded. Build the matching APK before publishing.');
  process.exit(0);
}
const baseline = JSON.parse(fs.readFileSync(baselineFile));
if (baseline.runtimeVersion !== config.runtimeVersion || baseline.fingerprint !== fingerprint)
  throw Error(
    'Native configuration changed. Create a new runtime and APK; do not publish this as a small update.',
  );
const source = path.join(mobile, 'work/ota-export');
const metadata = JSON.parse(fs.readFileSync(path.join(source, 'metadata.json')));
const android = metadata.fileMetadata.android;
const origin = new URL(config.updates.url).origin;
const directory = path.join(root, 'public/mobile-updates/assets');
fs.mkdirSync(directory, { recursive: true });
const mime = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  hbc: 'application/javascript',
  js: 'application/javascript',
};
const asset = (relative, key, launch = false, extension) => {
  relative = relative.replaceAll('\\', '/');
  const filename = path.resolve(source, relative);
  if (!filename.startsWith(source + path.sep)) throw Error('Asset path is outside the export');
  const bytes = fs.readFileSync(filename);
  const ext = extension || path.extname(relative).slice(1) || (launch ? 'js' : 'bin');
  const digest = createHash('sha256').update(bytes);
  const hash = digest.digest('hex');
  const name = hash + '.' + ext;
  const target = path.join(directory, name);
  if (fs.existsSync(target) && !fs.readFileSync(target).equals(bytes))
    throw Error('Immutable asset conflict');
  fs.writeFileSync(target, bytes);
  return {
    key: key || hash,
    hash: Buffer.from(hash, 'hex').toString('base64url'),
    contentType: launch ? 'application/javascript' : mime[ext] || 'application/octet-stream',
    ...(launch ? {} : { fileExtension: '.' + ext }),
    url: origin + '/mobile-updates/assets/' + name,
  };
};
const manifest = JSON.stringify({
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion: config.runtimeVersion,
  launchAsset: asset(android.bundle, null, true),
  assets: android.assets.map((a) =>
    asset(
      a.path,
      path.posix.basename(a.path.replaceAll('\\', '/'), path.extname(a.path)),
      false,
      a.ext,
    ),
  ),
  metadata: { channel: 'production' },
  extra: { expoClient: config },
});
const keyFile = path.join(root, 'android-app/work/update-signing/private-key.pem');
const signature = sign('RSA-SHA256', Buffer.from(manifest), fs.readFileSync(keyFile)).toString(
  'base64',
);
const certificate = new X509Certificate(
  fs.readFileSync(path.join(mobile, 'certs/certificate.pem')),
);
if (
  !verify(
    'RSA-SHA256',
    Buffer.from(manifest),
    certificate.publicKey,
    Buffer.from(signature, 'base64'),
  )
)
  throw Error('Signature verification failed');
const indexFile = path.join(root, 'cloud/mobile-releases.json');
const releases = JSON.parse(fs.readFileSync(indexFile));
const history = path.join(mobile, 'update-history');
fs.mkdirSync(history, { recursive: true });
const release = { manifest, signature };
fs.writeFileSync(
  path.join(history, JSON.parse(manifest).id + '.json'),
  JSON.stringify(release, null, 2) + '\n',
);
releases[config.runtimeVersion] = release;
fs.writeFileSync(indexFile, JSON.stringify(releases, null, 2) + '\n');
console.log('Signed update prepared:', JSON.parse(manifest).id, 'runtime:', config.runtimeVersion);
