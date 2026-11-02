import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  publicEncrypt,
  privateDecrypt,
  createHash,
  constants,
} from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
export const digest = (b) => createHash('sha256').update(b).digest('hex');
export function seal(bytes, publicKey, context) {
  const key = randomBytes(32),
    iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(gzipSync(bytes)), cipher.final()]);
  return Buffer.from(
    JSON.stringify({
      v: 1,
      context,
      key: publicEncrypt(
        { key: publicKey, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING },
        key,
      ).toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64'),
    }),
  );
}
export function unseal(bytes, privateKey, context) {
  const p = JSON.parse(Buffer.from(bytes).toString());
  if (p.v !== 1 || p.context !== context) throw Error('Backup context mismatch');
  const key = privateDecrypt(
    { key: privateKey, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING },
    Buffer.from(p.key, 'base64'),
  );
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(p.iv, 'base64'));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(p.tag, 'base64'));
  return gunzipSync(
    Buffer.concat([decipher.update(Buffer.from(p.data, 'base64')), decipher.final()]),
    { maxOutputLength: 8 * 1024 * 1024 },
  );
}
const exclude = new Set([
  'sessions',
  'account_tokens',
  'admin_verifications',
  'auth_limits',
  'system_metrics',
  'tenant_delete_codes',
  'tenant_sessions',
  'tenant_invitations',
  'admin_email_changes',
  'tenant_imports',
]);
export function snapshot(db) {
  const tables = db
    .prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .filter(
      (t) =>
        /^[a-z][a-z0-9_]*$/.test(t.name) &&
        !t.name.startsWith('sqlite_') &&
        !t.name.startsWith('nb_') &&
        !exclude.has(t.name),
    );
  db.transactionSync(() => {
    for (const t of tables) {
      t.columns = db
        .prepare(`PRAGMA table_info("${t.name}")`)
        .all()
        .map((c) => c.name);
      db.exec(
        `DROP TABLE IF EXISTS nb_snapshot_${t.name};CREATE TABLE nb_snapshot_${t.name} AS SELECT rowid AS nb_rowid,* FROM "${t.name}"`,
      );
      t.rows = db.prepare(`SELECT COUNT(*) n FROM nb_snapshot_${t.name}`).get().n;
    }
  });
  const selected = new Set(tables.map((t) => t.name));
  const schema = db
    .prepare(
      "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE type IN ('index','trigger') AND sql IS NOT NULL",
    )
    .all()
    .filter((t) => selected.has(t.tbl_name));
  return { v: 1, created_at: new Date().toISOString(), tables, schema, parts: [] };
}
export function snapshotPage(db, table, after) {
  const rows = db
    .prepare(
      `SELECT * FROM nb_snapshot_${table.name} WHERE nb_rowid>? ORDER BY nb_rowid LIMIT ${table.name === 'cloud_file_chunks' ? 1 : 25}`,
    )
    .all(after);
  return {
    after: rows.at(-1)?.nb_rowid ?? after,
    rows: rows.map((r) =>
      table.columns.map((c) =>
        r[c] instanceof ArrayBuffer || ArrayBuffer.isView(r[c])
          ? {
              $bytes: Buffer.from(
                r[c] instanceof ArrayBuffer ? r[c] : r[c].buffer,
                r[c].byteOffset || 0,
                r[c].byteLength,
              ).toString('base64'),
            }
          : r[c],
      ),
    ),
  };
}
export function dropSnapshot(db, manifest) {
  for (const t of manifest.tables) db.exec(`DROP TABLE IF EXISTS nb_snapshot_${t.name}`);
}
export function decodeRow(row) {
  return row.map((v) =>
    v && typeof v === 'object' && typeof v.$bytes === 'string'
      ? Buffer.from(v.$bytes, 'base64')
      : v,
  );
}
export async function restoreSnapshot(db, manifest, read) {
  if (
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all().length
  )
    throw Error('Restore requires an empty database');
  if (manifest.v !== 1 || !Array.isArray(manifest.tables)) throw Error('Unsupported backup');
  db.exec('PRAGMA foreign_keys=OFF;BEGIN');
  try {
    for (const t of manifest.tables) db.exec(t.sql);
    for (const t of manifest.tables) {
      const insert = db.prepare(
        `INSERT INTO "${t.name}" (${t.columns.map((c) => '"' + c + '"').join(',')}) VALUES(${t.columns.map(() => '?').join(',')})`,
      );
      let count = 0;
      for (const part of manifest.parts.filter((p) => p.table === t.name)) {
        const raw = await read(part);
        if (digest(raw) !== part.hash) throw Error('Backup chunk hash mismatch');
        const rows = JSON.parse(raw).rows;
        for (const row of rows) {
          insert.run(...decodeRow(row));
          count++;
        }
      }
      if (count !== t.rows) throw Error('Backup row count mismatch');
    }
    for (const s of manifest.schema) db.exec(s.sql);
    if (db.prepare('PRAGMA foreign_key_check').all().length)
      throw Error('Restored relationship check failed');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw Error('Restored integrity check failed');
    db.exec('COMMIT;PRAGMA foreign_keys=ON');
  } catch (e) {
    db.exec('ROLLBACK;PRAGMA foreign_keys=ON');
    throw e;
  }
}
