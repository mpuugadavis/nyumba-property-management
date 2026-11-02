import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { CloudBackups } from '../cloud/backups.mjs';
import { seal, unseal, restoreSnapshot, digest } from '../cloud/backup-format.mjs';
const pair = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const env = {
  CLOUD_BACKUP_PRIVATE_KEY: pair.privateKey,
  CLOUD_BACKUP_PUBLIC_KEY: pair.publicKey,
  B2_ACCESS_KEY_ID: 'test',
  B2_SECRET_ACCESS_KEY: 'test',
  BACKUPS_ENABLED: 'true',
};
function fixture(extra = {}) {
  const db = new DatabaseSync(':memory:');
  db.transactionSync = (fn) => {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  db.exec(
    `PRAGMA foreign_keys=ON;CREATE TABLE landlords(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE tenants(id TEXT PRIMARY KEY,owner_id TEXT REFERENCES landlords(id));CREATE TABLE receipts(id TEXT PRIMARY KEY,tenant_id TEXT REFERENCES tenants(id),snapshot TEXT);CREATE TRIGGER immutable_receipt_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'immutable');END;CREATE TABLE cloud_files(object_key TEXT PRIMARY KEY,size INTEGER);CREATE TABLE cloud_file_chunks(object_key TEXT REFERENCES cloud_files(object_key),part INTEGER,bytes BLOB,PRIMARY KEY(object_key,part));CREATE TABLE sessions(token_hash TEXT);INSERT INTO landlords VALUES('owner','Original');INSERT INTO tenants VALUES('tenant','owner');INSERT INTO receipts VALUES('receipt','tenant','{"amount":150000,"balance":30000}');INSERT INTO sessions VALUES('never-back-up-session');`,
  );
  const bytes = randomBytes(512 * 1024);
  db.prepare('INSERT INTO cloud_files VALUES(?,?)').run('id-photo', bytes.length);
  db.prepare('INSERT INTO cloud_file_chunks VALUES(?,?,?)').run('id-photo', 0, bytes);
  const files = new Map();
  const store = {
    put: async (k, b) => files.set(k, Buffer.from(b)),
    get: async (k) => files.get(k),
    listVersions: async () =>
      [...files].map(([key, b]) => ({ key, size: b.length, lastModified: new Date() })),
    remove: async (keys) => keys.forEach((k) => files.delete(k)),
  };
  const backups = new CloudBackups(db, { setAlarm: async () => {} }, { ...env, ...extra }, store);
  return { db, bytes, files, store, backups };
}
test('encrypted cloud snapshot restores document bytes, original receipts and constraints to an isolated database', async () => {
  const f = fixture();
  await f.backups.start(true);
  f.db.exec("UPDATE landlords SET name='Changed after snapshot'");
  for (let i = 0; i < 100 && f.backups.get('job'); i++) await f.backups.tick();
  assert.equal(f.backups.status().status, 'healthy');
  const key = f.backups.get('status').manifest;
  const manifest = JSON.parse(unseal(f.files.get(key), pair.privateKey, key));
  assert.equal(
    manifest.tables.some((t) => t.name === 'sessions'),
    false,
  );
  const restored = new DatabaseSync(':memory:');
  await restoreSnapshot(restored, manifest, async (p) =>
    unseal(f.files.get(p.key), pair.privateKey, p.key),
  );
  assert.equal(restored.prepare('SELECT name FROM landlords').get().name, 'Original');
  assert.equal(
    restored.prepare('SELECT snapshot FROM receipts').get().snapshot,
    '{"amount":150000,"balance":30000}',
  );
  assert.equal(
    digest(restored.prepare('SELECT bytes FROM cloud_file_chunks').get().bytes),
    digest(f.bytes),
  );
  assert.throws(() => restored.exec('DELETE FROM receipts'), /immutable/);
  assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length, 0);
  await assert.rejects(
    restoreSnapshot(restored, manifest, async () => Buffer.from('')),
    /empty/,
  );
  restored.close();
  f.db.close();
});
test('wrong context and modified ciphertext cannot decrypt', () => {
  const sealed = seal(Buffer.from('private information'), pair.publicKey, 'a');
  assert.equal(sealed.includes(Buffer.from('private information')), false);
  assert.throws(() => unseal(sealed, pair.privateKey, 'b'), /context/);
  const p = JSON.parse(sealed);
  p.data = (p.data[0] === 'A' ? 'B' : 'A') + p.data.slice(1);
  assert.throws(() => unseal(Buffer.from(JSON.stringify(p)), pair.privateKey, 'a'));
});
test('legacy reset flags cannot delete production records during backup', async () => {
  const f = fixture({ TEST_DATA_RESET: 'approved-2026-11-01' });
  await f.backups.start(true);
  for (let i = 0; i < 100 && f.backups.get('job'); i++) await f.backups.tick();
  assert.equal(f.backups.status().status, 'healthy');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tenants').get().n, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM landlords').get().n, 1);
  assert.equal(f.backups.get('cleanup'), null);
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name='immutable_receipt_delete'",
      )
      .get().n,
    1,
  );
  f.db.close();
});
test('failed download verification never clears records or reports success', async () => {
  const f = fixture({ TEST_DATA_RESET: 'approved-2026-11-01' });
  f.store.get = async () => Buffer.from('broken');
  await f.backups.start(true);
  for (let i = 0; i < 100 && f.backups.get('job'); i++) await f.backups.tick();
  assert.equal(f.backups.status().status, 'failed');
  assert.equal(f.backups.status().last_success, null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM receipts').get().n, 1);
  assert.equal(f.backups.get('cleanup'), null);
  f.db.close();
});
test('backup preserves records added after its consistent snapshot', async () => {
  const f = fixture({ TEST_DATA_RESET: 'approved-2026-11-01' });
  await f.backups.start(true);
  f.db.exec("INSERT INTO tenants VALUES('new-real-record','owner')");
  for (let i = 0; i < 100 && f.backups.get('job'); i++) await f.backups.tick();
  assert.equal(f.backups.get('cleanup'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM receipts').get().n, 1);
  f.db.close();
});

test('overdue or invalid verification dates cannot report healthy backup protection', () => {
  const f = fixture();
  try {
    f.backups.set('status', {
      status: 'healthy',
      last_success: new Date().toISOString(),
      last_verified: new Date(Date.now() - 37 * 3600000).toISOString(),
    });
    assert.equal(f.backups.status().status, 'stale');
    f.backups.set('status', { status: 'healthy', last_verified: 'invalid' });
    assert.equal(f.backups.status().status, 'stale');
    f.backups.set('status', { status: 'failed', last_success: new Date().toISOString() });
    assert.match(f.backups.status().message, /could not be completed/);
  } finally {
    f.db.close();
  }
});
