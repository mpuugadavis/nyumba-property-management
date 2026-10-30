import { backup, DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('NYUMBA-BACKUP-1\n');
const HEADER_SIZE = MAGIC.length + 12;

export function backupKey(value) {
  const key = Buffer.isBuffer(value) ? value : Buffer.from(value || '', 'base64');
  if (key.length !== 32)
    throw new Error('BACKUP_KEY must be a base64-encoded 32-byte encryption key');
  return key;
}

export function verifyDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const result = db.prepare('PRAGMA integrity_check').all();
    if (result.length !== 1 || result[0].integrity_check !== 'ok')
      throw new Error('Database integrity validation failed');
    if (db.prepare('PRAGMA foreign_key_check').all().length)
      throw new Error('Database foreign-key validation failed');
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    for (const table of [
      'landlords',
      'properties',
      'tenants',
      'payments',
      'receipts',
      'audit_log',
    ]) {
      if (!tables.has(table)) throw new Error(`Backup is missing required table ${table}`);
    }
    return {
      integrity: 'ok',
      receipts: db.prepare('SELECT COUNT(*) count FROM receipts').get().count,
      payments: db.prepare('SELECT COUNT(*) count FROM payments').get().count,
    };
  } finally {
    db.close();
  }
}

export async function createBackup(database, destination, encryptionKey) {
  const key = backupKey(encryptionKey);
  const target = resolve(destination);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const temporary = await mkdtemp(join(tmpdir(), 'nyumba-backup-'));
  const snapshot = join(temporary, 'snapshot.sqlite');
  const pending = `${target}.${randomBytes(6).toString('hex')}.pending`;
  try {
    await backup(database, snapshot);
    const validation = verifyDatabase(snapshot);
    const iv = randomBytes(12);
    await writeFile(pending, Buffer.concat([MAGIC, iv]), { mode: 0o600, flag: 'wx' });
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    await pipeline(
      createReadStream(snapshot),
      cipher,
      createWriteStream(pending, { flags: 'a', mode: 0o600 }),
    );
    await appendFile(pending, cipher.getAuthTag());
    await rename(pending, target);
    return { path: target, encrypted: true, ...validation };
  } finally {
    await rm(pending, { force: true });
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function restoreBackup(source, destination, encryptionKey) {
  const key = backupKey(encryptionKey);
  const target = resolve(destination);
  try {
    await stat(target);
    throw new Error(
      'Restore destination already exists. Use a new path; never overwrite a running database.',
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const file = await stat(source);
  if (file.size <= HEADER_SIZE + 16) throw new Error('Invalid backup file');
  const handle = await import('node:fs/promises').then((fs) => fs.open(source, 'r'));
  const header = Buffer.alloc(HEADER_SIZE);
  const tag = Buffer.alloc(16);
  try {
    await handle.read(header, 0, HEADER_SIZE, 0);
    await handle.read(tag, 0, 16, file.size - 16);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Unknown backup format');
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const pending = `${target}.${randomBytes(6).toString('hex')}.restoring`;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    await pipeline(
      createReadStream(source, { start: HEADER_SIZE, end: file.size - 17 }),
      decipher,
      createWriteStream(pending, { flags: 'wx', mode: 0o600 }),
    );
    const validation = verifyDatabase(pending);
    // Destination remains absent until complete authentication and validation.
    await rename(pending, target);
    return { path: target, ...validation };
  } finally {
    await rm(pending, { force: true });
  }
}

export async function pruneBackups(directory, retentionDays = 30) {
  if (!Number.isSafeInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650)
    throw new Error('Backup retention must be between 1 and 3650 days');
  const root = resolve(directory);
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const files = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isFile() || !/^nyumba-[0-9TZ.\-]+-[a-f0-9]{8}\.nyb$/.test(entry.name)) continue;
    const path = join(root, entry.name);
    files.push({ path, modified: (await stat(path)).mtimeMs });
  }
  files.sort((a, b) => b.modified - a.modified);
  let removed = 0;
  // Always retain the newest validated snapshot, even across a long outage.
  for (const file of files.slice(1)) {
    if (file.modified < cutoff) {
      await unlink(file.path);
      removed++;
    }
  }
  return { removed, retention_days: retentionDays };
}
