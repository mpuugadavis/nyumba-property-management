// Preserve the existing synchronous SQLite ledger on Cloudflare's durable SQLite storage.
export class DurableDatabase {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
  }
  exec(sql) {
    this.sql.exec(sql.replace(/PRAGMA\s+journal_mode\s*=\s*WAL\s*;/gi, ''));
  }
  prepare(sql) {
    const execute = (args) => this.sql.exec(sql, ...args);
    return {
      all: (...args) => execute(args).toArray(),
      get: (...args) => execute(args).toArray()[0],
      run: (...args) => {
        execute(args).toArray();
        return this.sql
          .exec('SELECT changes() AS changes,last_insert_rowid() AS lastInsertRowid')
          .toArray()[0];
      },
    };
  }
  transactionSync(callback) {
    return this.storage.transactionSync(callback);
  }
}

// Private documents use the Free plan's hard-limited SQLite storage, not metered R2.
export function durableDocuments(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS cloud_files(object_key TEXT PRIMARY KEY,size INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS cloud_file_chunks(object_key TEXT NOT NULL REFERENCES cloud_files(object_key),part INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(object_key,part));
 CREATE TABLE IF NOT EXISTS cloud_upload_limits(day TEXT PRIMARY KEY,attempts INTEGER NOT NULL);`);
  return {
    async put(key, bytes) {
      database.transactionSync(() => {
        const day = new Date().toISOString().slice(0, 10);
        const attempts =
          database.prepare('SELECT attempts FROM cloud_upload_limits WHERE day=?').get(day)
            ?.attempts || 0;
        const totals = database
          .prepare('SELECT COUNT(*) count,COALESCE(SUM(size),0) size FROM cloud_files')
          .get();
        const ownerPrefix = /^tenant-documents\/[a-f0-9]{64}\//.exec(key)?.[0];
        if (ownerPrefix) {
          const used = database
            .prepare(
              'SELECT COALESCE(SUM(size),0) n FROM cloud_files WHERE substr(object_key,1,?)=?',
            )
            .get(ownerPrefix.length, ownerPrefix).n;
          if (used + bytes.length > 100 * 1024 * 1024)
            throw new Error('This landlord has reached the 100 MB private document allowance');
        }
        if (
          attempts >= 1000 ||
          totals.count >= 20000 ||
          totals.size + bytes.length > 1024 * 1024 * 1024
        )
          throw new Error('Free private document allowance reached');
        database
          .prepare(
            'INSERT INTO cloud_upload_limits VALUES(?,1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1',
          )
          .run(day);
        database.prepare('INSERT INTO cloud_files VALUES(?,?)').run(key, bytes.length);
        for (let offset = 0, part = 0; offset < bytes.length; offset += 512 * 1024, part++) {
          const slice = bytes.subarray(offset, Math.min(bytes.length, offset + 512 * 1024));
          database
            .prepare('INSERT INTO cloud_file_chunks VALUES(?,?,?)')
            .run(
              key,
              part,
              slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
            );
        }
      });
    },
    async get(key) {
      if (!database.prepare('SELECT object_key FROM cloud_files WHERE object_key=?').get(key))
        throw new Error('Document not found');
      return Buffer.concat(
        database
          .prepare('SELECT bytes FROM cloud_file_chunks WHERE object_key=? ORDER BY part')
          .all(key)
          .map((row) => Buffer.from(row.bytes)),
      );
    },
    async delete(key) {
      database.transactionSync(() => {
        database.prepare('DELETE FROM cloud_file_chunks WHERE object_key=?').run(key);
        database.prepare('DELETE FROM cloud_files WHERE object_key=?').run(key);
      });
    },
  };
}
