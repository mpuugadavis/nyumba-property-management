import { randomUUID } from 'node:crypto';
import {
  snapshot,
  snapshotPage,
  dropSnapshot,
  seal,
  unseal,
  digest,
  decodeRow,
} from './backup-format.mjs';
import { b2Store } from './b2.mjs';
const PREFIX = 'nyumba/backups/';
export class CloudBackups {
  constructor(db, storage, env, store) {
    this.db = db;
    this.storage = storage;
    this.env = env;
    this.store = store || (env.B2_ACCESS_KEY_ID && env.B2_SECRET_ACCESS_KEY ? b2Store(env) : null);
    db.exec('CREATE TABLE IF NOT EXISTS nb_state(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  }
  get(key) {
    const r = this.db.prepare('SELECT value FROM nb_state WHERE key=?').get(key);
    return r ? JSON.parse(r.value) : null;
  }
  set(key, value) {
    this.db
      .prepare(
        'INSERT INTO nb_state VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      )
      .run(key, JSON.stringify(value));
  }
  configured() {
    return Boolean(
      this.env.CLOUD_BACKUP_PRIVATE_KEY &&
      this.env.CLOUD_BACKUP_PUBLIC_KEY &&
      this.env.B2_ACCESS_KEY_ID &&
      this.env.B2_SECRET_ACCESS_KEY,
    );
  }
  status() {
    const s = this.get('status') || {};
    return {
      status: this.configured() ? s.status || 'ready' : 'unconfigured',
      can_run: this.configured() && s.status !== 'running',
      scheduled: this.env.BACKUPS_ENABLED === 'true',
      last_success: s.last_success || null,
      last_verified: s.last_verified || null,
      last_error: s.last_error || null,
      diagnostic: s.diagnostic || null,
      message:
        s.status === 'running'
          ? 'Encrypted backup and recovery verification are running.'
          : s.last_success
            ? 'Encrypted backup saved and restored into isolated verification tables.'
            : this.configured()
              ? 'Ready for the first encrypted backup.'
              : 'Backup encryption or storage credentials are missing.',
      cleanup: this.get('cleanup'),
    };
  }
  async start(force = false) {
    if (!this.configured()) throw Error('Backup credentials are incomplete');
    if (this.get('job')) return { ok: true, started: false };
    const status = this.get('status') || {};
    if (
      !force &&
      status.last_success &&
      Date.now() - Date.parse(status.last_success) < 23 * 3600000 &&
      (!this.get('cleanup') || this.get('post_cleanup_backup'))
    )
      return { ok: true, started: false };
    const old = this.get('abandoned');
    if (old) {
      dropSnapshot(this.db, old);
      this.dropVerification(old);
      this.set('abandoned', null);
    }
    // Keep three recent copies and never prune the most recent validated copy.
    const objects = await this.store.listVersions(PREFIX);
    const groups = [
      ...new Set(
        objects.filter((o) => o.key.endsWith('/manifest.nyb')).map((o) => o.key.split('/')[2]),
      ),
    ]
      .sort()
      .reverse();
    const obsolete = objects.filter(
      (o) =>
        !groups.slice(0, 3).includes(o.key.split('/')[2]) &&
        Date.now() - new Date(o.lastModified).getTime() > 3 * 86400000,
    );
    if (obsolete.length) await this.store.remove([...new Set(obsolete.map((o) => o.key))]);
    const remaining = objects.filter((o) => !obsolete.includes(o));
    const documentBytes = this.db
      .prepare('SELECT COALESCE(SUM(size),0) n FROM cloud_files')
      .get().n;
    if (
      remaining.reduce((n, o) => n + o.size, 0) + documentBytes * 1.6 + 50 * 1048576 >
      8 * 1024 ** 3
    )
      throw Error('Backup storage allowance needs attention');
    const manifest = snapshot(this.db);
    manifest.id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
    this.set('job', { manifest, table: 0, after: 0, stage: 'upload', verifyIndex: 0 });
    this.set('status', { ...status, status: 'running', last_error: null });
    await this.storage.setAlarm(Date.now() + 1000);
    return { ok: true, started: true };
  }
  async tick() {
    const job = this.get('job');
    if (!job) return;
    try {
      for (let step = 0; step < 10; step++) {
        if (job.stage === 'upload') {
          const t = job.manifest.tables[job.table];
          if (!t) {
            job.stage = 'verify';
            for (const table of job.manifest.tables)
              this.db.exec(
                `DROP TABLE IF EXISTS nb_verify_${table.name};CREATE TABLE nb_verify_${table.name} AS SELECT * FROM nb_snapshot_${table.name} WHERE 0`,
              );
            this.set('job', job);
            continue;
          }
          const page = snapshotPage(this.db, t, job.after);
          if (!page.rows.length) {
            job.table++;
            job.after = 0;
            this.set('job', job);
            continue;
          }
          const raw = Buffer.from(JSON.stringify({ rows: page.rows })),
            key =
              PREFIX +
              job.manifest.id +
              '/' +
              String(job.manifest.parts.length).padStart(6, '0') +
              '.nyb';
          await this.store.put(key, seal(raw, this.env.CLOUD_BACKUP_PUBLIC_KEY, key));
          job.manifest.parts.push({
            key,
            table: t.name,
            hash: digest(raw),
            rows: page.rows.length,
          });
          job.after = page.after;
          this.set('job', job);
        } else {
          const part = job.manifest.parts[job.verifyIndex];
          if (!part) {
            await this.finish(job);
            return;
          }
          const raw = unseal(
            await this.store.get(part.key),
            this.env.CLOUD_BACKUP_PRIVATE_KEY,
            part.key,
          );
          if (digest(raw) !== part.hash) throw Error('Backup verification failed');
          const t = job.manifest.tables.find((t) => t.name === part.table),
            rows = JSON.parse(raw).rows;
          this.db.transactionSync(() => {
            const insert = this.db.prepare(
              `INSERT INTO nb_verify_${t.name} (${t.columns.map((c) => '"' + c + '"').join(',')}) VALUES(${t.columns.map(() => '?')})`,
            );
            for (const row of rows) insert.run(...decodeRow(row));
            job.verifyIndex++;
            this.set('job', job);
          });
        }
      }
      await this.storage.setAlarm(Date.now() + 1000);
    } catch (error) {
      const old = this.get('status') || {};
      this.set('status', {
        ...old,
        status: 'failed',
        diagnostic: job.stage+'_'+String(error.code||error.name||'unknown').replace(/[^a-z0-9_]/gi,''),
        last_error:
          'Backup did not finish. Check storage credentials, allowance and provider availability.',
      });
      this.set('abandoned', job.manifest);
      this.set('job', null);
      console.error(JSON.stringify({ event: 'backup.failed', code: 'backup_operation_failed' }));
    }
  }
  async finish(job) {
    const manifest = job.manifest,
      selected = new Set(manifest.tables.map((t) => t.name));
    for (const t of manifest.tables) {
      const count = this.db.prepare(`SELECT COUNT(*) n FROM nb_verify_${t.name}`).get().n;
      if (count !== t.rows) throw Error('Restored row count mismatch');
      const keys = this.db.prepare(`PRAGMA foreign_key_list("${t.name}")`).all();
      for (const k of keys) {
        if (!selected.has(k.table)) continue;
        const target =
          k.to ||
          this.db
            .prepare(`PRAGMA table_info("${k.table}")`)
            .all()
            .find((c) => c.pk)?.name;
        if (!target) throw Error('Recovery relationship unknown');
        const broken = this.db
          .prepare(
            `SELECT COUNT(*) n FROM nb_verify_${t.name} child WHERE child."${k.from}" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nb_verify_${k.table} parent WHERE parent."${target}"=child."${k.from}")`,
          )
          .get().n;
        if (broken) throw Error('Recovery relationship check failed');
      }
    }
    const key = PREFIX + manifest.id + '/manifest.nyb',
      raw = Buffer.from(JSON.stringify(manifest));
    await this.store.put(key, seal(raw, this.env.CLOUD_BACKUP_PUBLIC_KEY, key));
    if (
      digest(unseal(await this.store.get(key), this.env.CLOUD_BACKUP_PRIVATE_KEY, key)) !==
      digest(raw)
    )
      throw Error('Backup manifest verification failed');
    const now = new Date().toISOString();
    this.set('status', {
      status: 'healthy',
      last_success: now,
      last_verified: now,
      last_error: null,
      manifest: key,
    });
    const alreadyClean = this.get('cleanup');
    if (
      this.env.TEST_DATA_RESET === 'approved-2026-11-01' &&
      !alreadyClean &&
      !this.get('cleanup_attempted')
    ) {
      this.set('cleanup_attempted', true);
      this.clearTestRecords(manifest);
    }
    if (alreadyClean) this.set('post_cleanup_backup', true);
    this.set('job', null);
    dropSnapshot(this.db, manifest);
    this.dropVerification(manifest);
    console.info(
      JSON.stringify({
        event: 'backup.verified',
        time: now,
        tables: manifest.tables.length,
        parts: manifest.parts.length,
      }),
    );
  }
  dropVerification(manifest) {
    for (const t of manifest.tables) this.db.exec(`DROP TABLE IF EXISTS nb_verify_${t.name}`);
  }
  clearTestRecords(manifest) {
    const keep = new Set([
      'landlords',
      'estate_profiles',
      'account_access',
      'schema_migrations',
      'audit_log',
      'receipt_sequence',
    ]);
    const targets = manifest.tables.filter((t) => !keep.has(t.name));
    const selected = new Set(targets.map((t) => t.name)),
      done = new Set(),
      order = [];
    const visit = (t) => {
      if (done.has(t)) return;
      done.add(t);
      for (const fk of this.db.prepare(`PRAGMA foreign_key_list("${t}")`).all())
        if (selected.has(fk.table)) visit(fk.table);
      order.push(t);
    };
    for (const t of targets) visit(t.name);
    const triggers = this.db
      .prepare("SELECT name,tbl_name,sql FROM sqlite_master WHERE type='trigger'")
      .all()
      .filter((t) => selected.has(t.tbl_name));
    this.db.transactionSync(() => {
      // Abort rather than deleting any record changed after the verified snapshot.
      for (const t of targets) {
        const cols = t.columns.map((c) => '"' + c + '"').join(',');
        if (
          this.db.prepare(`SELECT COUNT(*) n FROM "${t.name}"`).get().n !== t.rows ||
          this.db
            .prepare(
              `SELECT ${cols} FROM "${t.name}" EXCEPT SELECT ${cols} FROM nb_snapshot_${t.name} LIMIT 1`,
            )
            .get() ||
          this.db
            .prepare(
              `SELECT ${cols} FROM nb_snapshot_${t.name} EXCEPT SELECT ${cols} FROM "${t.name}" LIMIT 1`,
            )
            .get()
        )
          throw Error('Records changed after backup; test cleanup stopped');
      }
      for (const t of triggers) this.db.exec(`DROP TRIGGER "${t.name}"`);
      for (const t of order.reverse()) this.db.exec(`DELETE FROM "${t}"`);
      for (const t of triggers) this.db.exec(t.sql);
      const result = {
        completed_at: new Date().toISOString(),
        tables: targets.map((t) => ({ name: t.name, removed: t.rows })),
        preserved: 'Sign-in accounts, estate profiles, security and audit history',
      };
      this.set('cleanup', result);
    });
    console.info(JSON.stringify({ event: 'test_data.cleared', tables: targets.length }));
  }
}
