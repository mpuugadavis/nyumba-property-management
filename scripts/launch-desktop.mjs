import './load-env.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const hosted = process.env.NYUMBA_HOSTED_URL || '';
if (hosted && !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(hosted))
  throw new Error('Use the HTTPS Nyumba hosting address');
const address = hosted ? hosted.replace(/\/$/, '') + '/' : 'http://127.0.0.1:4173/';
function openBrowser() {
  if (process.platform === 'win32')
    spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${address}'`], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref();
  else console.log(`Open ${address}`);
}
if (hosted) {
  console.log('Opening the hosted Nyumba system. Your local database is retained as a backup.');
  openBrowser();
  process.exit(0);
}
try {
  const response = await fetch(address + 'api/health', { signal: AbortSignal.timeout(2000) });
  if (response.ok && (await response.json()).service === 'Nyumba') {
    console.log('Nyumba is already running on this computer. Opening it.');
    openBrowser();
    process.exit(0);
  }
} catch {}
const data = join(root, 'data'),
  backups = join(root, 'backups');
await mkdir(data, { recursive: true });
await mkdir(backups, { recursive: true });
const keyPath = join(data, '.backup-key');
let key;
try {
  key = await readFile(keyPath, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  key = randomBytes(32).toString('base64');
  await writeFile(keyPath, key, { flag: 'wx', mode: 0o600 });
}
Object.assign(process.env, {
  NODE_ENV: 'development',
  NYUMBA_LOCAL_BUILT: 'true',
  NYUMBA_DATA_DIR: data,
  BACKUP_DIR: backups,
  BACKUP_KEY: key.trim(),
  HOST: '127.0.0.1',
  PORT: '4173',
});
console.log(
  'Keep this window running while you use Nyumba. Keep a separate off-device backup and protect your backup key.',
);
const { startServer } = await import('../backend/server.mjs');
await startServer();
openBrowser();
