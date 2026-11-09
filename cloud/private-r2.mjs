import { durableDocuments } from './sqlite-adapter.mjs';
import { b2Store } from './b2.mjs';
import { seal, unseal, digest } from './backup-format.mjs';
const MAX = 5 * 1024 ** 2,
  PART = 2 * 1024 ** 2;
export function privateFiles(db, env, backupStore = null) {
  const legacy = durableDocuments(db);
  if (!env.DOCUMENTS_R2) return { ...legacy, kind: 'sqlite', prefix: '' };
  db.exec(`CREATE TABLE IF NOT EXISTS r2_objects(object_key TEXT PRIMARY KEY,size INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS r2_backup_parts(object_key TEXT NOT NULL,part INTEGER NOT NULL,backup_key TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(object_key,part));`);
  const store =
      backupStore || (env.B2_ACCESS_KEY_ID && env.B2_SECRET_ACCESS_KEY ? b2Store(env) : null),
    bucket = env.DOCUMENTS_R2;
  async function recover(key) {
    const rows = db
      .prepare('SELECT * FROM r2_backup_parts WHERE object_key=? ORDER BY part')
      .all(key);
    if (!rows.length || !store || !env.CLOUD_BACKUP_PRIVATE_KEY)
      throw Error('Private recovery copy unavailable');
    const chunks = [];
    let size = 0;
    for (const row of rows) {
      const raw = unseal(
        await store.get(row.backup_key),
        env.CLOUD_BACKUP_PRIVATE_KEY,
        row.backup_key,
      );
      if (digest(raw) !== row.hash) throw Error('Recovery verification failed');
      size += raw.length;
      if (size > MAX) throw Error('Document too large');
      chunks.push(raw);
    }
    return Buffer.concat(chunks, size);
  }
  return {
    kind: 'r2',
    prefix: 'r2/',
    async put(key, bytes, type) {
      if (!key.startsWith('r2/tenant-documents/') || bytes.length > MAX)
        throw Error('Invalid private document');
      if (!store || !env.CLOUD_BACKUP_PUBLIC_KEY || !env.CLOUD_BACKUP_PRIVATE_KEY)
        throw Error('Private document backup is not configured');
      // Reserve a conservative backup budget; never silently enable paid storage.
      const raw = db.prepare('SELECT COALESCE(SUM(size),0) n FROM r2_objects').get().n;
      const backups = (await store.list('nyumba/backups/')).reduce((s, o) => s + o.size, 0);
      if (backups + (raw + bytes.length) * 1.6 + 128 * 1024 ** 2 > 8 * 1024 ** 3)
        throw Error('Independent backup capacity needs attention');
      const object = await bucket.put(key, bytes, { httpMetadata: { contentType: type } });
      if (!object || object.size !== bytes.length) throw Error('Private upload size mismatch');
      db.prepare(
        'INSERT INTO r2_objects VALUES(?,?,1,?) ON CONFLICT(object_key) DO UPDATE SET active=1,size=excluded.size',
      ).run(key, bytes.length, new Date().toISOString());
      for (let offset = 0, part = 0; offset < bytes.length; offset += PART, part++) {
        const raw = bytes.subarray(offset, Math.min(bytes.length, offset + PART)),
          backupKey = `nyumba/documents/${key}/${part}.nyb`;
        db.prepare(
          'INSERT INTO r2_backup_parts VALUES(?,?,?,?) ON CONFLICT(object_key,part) DO UPDATE SET backup_key=excluded.backup_key,hash=excluded.hash',
        ).run(key, part, backupKey, digest(raw));
        await store.put(backupKey, seal(raw, env.CLOUD_BACKUP_PUBLIC_KEY, backupKey));
        if (
          digest(unseal(await store.get(backupKey), env.CLOUD_BACKUP_PRIVATE_KEY, backupKey)) !==
          digest(raw)
        )
          throw Error('Independent document backup verification failed');
      }
    },
    async get(key) {
      if (!key.startsWith('r2/')) return legacy.get(key);
      let object;
      try {
        object = await bucket.get(key);
      } catch {
        return recover(key);
      }
      if (!object) return recover(key);
      if (object.size > MAX) throw Error('Private document exceeds size limit');
      const bytes = Buffer.from(await object.arrayBuffer());
      if (bytes.length !== object.size) throw Error('Private document size mismatch');
      return bytes;
    },
    async delete(key) {
      if (!key.startsWith('r2/')) return legacy.delete(key);
      await bucket.delete(key);
      db.prepare('UPDATE r2_objects SET active=0,created_at=? WHERE object_key=?').run(
        new Date().toISOString(),
        key,
      );
    },
    async reconcile() {
      // One bounded native listing per maintenance pass; no dashboard bucket scans.
      db.exec('CREATE TABLE IF NOT EXISTS r2_scan(id INTEGER PRIMARY KEY,cursor TEXT)');
      const cursor = db.prepare('SELECT cursor FROM r2_scan WHERE id=1').get()?.cursor || undefined;
      const page = await bucket.list({
        prefix: 'r2/tenant-documents/',
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      for (const object of page.objects)
        db.prepare('UPDATE r2_objects SET size=? WHERE object_key=? AND active=1').run(
          object.size,
          object.key,
        );
      db.prepare(
        'INSERT INTO r2_scan VALUES(1,?) ON CONFLICT(id) DO UPDATE SET cursor=excluded.cursor',
      ).run(page.truncated ? page.cursor : null);
      const expired = db
        .prepare('SELECT object_key FROM r2_objects WHERE active=0 AND created_at<? LIMIT 100')
        .all(new Date(Date.now() - 3 * 86400000).toISOString());
      const keys = expired.flatMap((o) =>
        db
          .prepare('SELECT backup_key FROM r2_backup_parts WHERE object_key=?')
          .all(o.object_key)
          .map((p) => p.backup_key),
      );
      if (store && keys.length) await store.remove(keys);
      db.transactionSync(() => {
        for (const o of expired) {
          db.prepare('DELETE FROM r2_backup_parts WHERE object_key=?').run(o.object_key);
          db.prepare('DELETE FROM r2_objects WHERE object_key=? AND active=0').run(o.object_key);
        }
      });
      return { objects: page.objects.length, complete: !page.truncated };
    },
  };
}
