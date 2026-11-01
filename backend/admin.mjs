import { randomInt, timingSafeEqual } from 'node:crypto';
import { hash } from './ledger.mjs';

const deny = (message, status = 403) => Object.assign(new Error(message), { status });
export class Administration {
  constructor(ledger, accounts, env) {
    this.db = ledger;
    this.accounts = accounts;
    this.allowed = new Set(
      (env.ADMIN_EMAILS || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    ledger.db.exec(`CREATE TABLE IF NOT EXISTS admin_verifications (
      session_hash TEXT PRIMARY KEY, code_hash TEXT, expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, verified_until INTEGER NOT NULL DEFAULT 0,
      requested_at INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS system_metrics (
      hour TEXT PRIMARY KEY, requests INTEGER NOT NULL, errors INTEGER NOT NULL,
      failures INTEGER NOT NULL, total_ms INTEGER NOT NULL, max_ms INTEGER NOT NULL);`);
  }
  eligible(owner) {
    const p = this.accounts.publicProfile(owner);
    return Boolean(p?.email_verified && this.allowed.has(p.email.toLowerCase()));
  }
  status(session) {
    const eligible = this.eligible(session.owner_id);
    const v =
      eligible &&
      this.db.one(
        'SELECT verified_until FROM admin_verifications WHERE session_hash=?',
        session.tokenHash,
      );
    return {
      eligible,
      verified: Boolean(v && v.verified_until > Date.now()),
      email_available: Boolean(this.accounts.sendMail),
    };
  }
  async challenge(session, ip) {
    if (!this.eligible(session.owner_id)) throw deny('Administrator access is required');
    if (!this.accounts.sendMail) throw deny('Administrator email verification is unavailable', 503);
    this.accounts.limit('admin-code-send', ip, session.owner_id);
    const now = Date.now();
    const old = this.db.one(
      'SELECT requested_at FROM admin_verifications WHERE session_hash=?',
      session.tokenHash,
    );
    if (old && old.requested_at > now - 60000)
      throw deny('Wait one minute before requesting another code', 429);
    const code = String(randomInt(10000000, 100000000));
    this.db.run(
      'DELETE FROM admin_verifications WHERE expires_at<? AND verified_until<?',
      now,
      now,
    );
    this.db.run(
      `INSERT INTO admin_verifications VALUES(?,?,?,0,0,?)
      ON CONFLICT(session_hash) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,
      attempts=0,verified_until=0,requested_at=excluded.requested_at`,
      session.tokenHash,
      hash(session.tokenHash + ':' + code),
      now + 10 * 60000,
      now,
    );
    try {
      await this.accounts.sendMail({
        to: this.accounts.publicProfile(session.owner_id).email,
        subject: 'Nyumba administrator verification code',
        text: `Your Nyumba administrator code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, review your account security.`,
      });
    } catch {
      this.db.run('DELETE FROM admin_verifications WHERE session_hash=?', session.tokenHash);
      throw deny('Unable to send the administrator code. Please retry later.', 503);
    }
    this.db.audit(session.owner_id, 'admin.code_requested', session.owner_id);
    return { ok: true };
  }
  verify(session, code, ip) {
    if (!this.eligible(session.owner_id)) throw deny('Administrator access is required');
    this.accounts.limit('admin-code-verify', ip, session.owner_id);
    const now = Date.now();
    const row = this.db.one(
      'SELECT * FROM admin_verifications WHERE session_hash=?',
      session.tokenHash,
    );
    if (!row || row.expires_at <= now || row.attempts >= 5 || !row.code_hash)
      throw deny('Request a new administrator code', 401);
    this.db.run(
      'UPDATE admin_verifications SET attempts=attempts+1 WHERE session_hash=?',
      session.tokenHash,
    );
    if (
      typeof code !== 'string' ||
      !/^\d{8}$/.test(code) ||
      !timingSafeEqual(
        Buffer.from(hash(session.tokenHash + ':' + code)),
        Buffer.from(row.code_hash),
      )
    ) {
      this.db.audit(session.owner_id, 'admin.verification_failed', session.owner_id);
      throw deny('The administrator code is incorrect', 401);
    }
    this.db.run(
      'UPDATE admin_verifications SET code_hash=NULL,verified_until=? WHERE session_hash=?',
      Math.min(now + 30 * 60000, session.expires_at),
      session.tokenHash,
    );
    this.db.audit(session.owner_id, 'admin.verified', session.owner_id);
    return { ok: true };
  }
  record(status, milliseconds, failedLogin) {
    const hour = new Date().toISOString().slice(0, 13);
    const ms = Math.max(0, Math.round(milliseconds));
    this.db.run(
      `INSERT INTO system_metrics VALUES(?,1,?,?,?,?) ON CONFLICT(hour) DO UPDATE SET
      requests=requests+1,errors=errors+excluded.errors,failures=failures+excluded.failures,
      total_ms=total_ms+excluded.total_ms,max_ms=MAX(max_ms,excluded.max_ms)`,
      hour,
      status >= 500 ? 1 : 0,
      failedLogin ? 1 : 0,
      ms,
      ms,
    );
    this.db.run(
      'DELETE FROM system_metrics WHERE hour<?',
      new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 13),
    );
  }
  overview(session) {
    if (!this.status(session).verified) throw deny('Verify your administrator code first', 403);
    const count = (name) => this.db.one(`SELECT COUNT(*) n FROM ${name}`).n;
    const cutoff = new Date(Date.now() - 24 * 3600000).toISOString().slice(0, 13);
    const metrics = this.db.all('SELECT * FROM system_metrics WHERE hour>=? ORDER BY hour', cutoff);
    const totals = metrics.reduce(
      (a, r) => ({
        requests: a.requests + r.requests,
        errors: a.errors + r.errors,
        failures: a.failures + r.failures,
        total_ms: a.total_ms + r.total_ms,
        max_ms: Math.max(a.max_ms, r.max_ms),
      }),
      { requests: 0, errors: 0, failures: 0, total_ms: 0, max_ms: 0 },
    );
    const tables = this.db.all("SELECT name FROM sqlite_master WHERE type='table'");
    const documents = tables.some((t) => t.name === 'cloud_files')
      ? this.db.one('SELECT COUNT(*) files,COALESCE(SUM(size),0) bytes FROM cloud_files')
      : null;
    const result = {
      generated_at: new Date().toISOString(),
      landlords: count('landlords'),
      active_landlords: this.db.one(
        'SELECT COUNT(DISTINCT owner_id) n FROM sessions WHERE expires_at>?',
        Date.now(),
      ).n,
      properties: count('properties'),
      tenant_records: count('tenants'),
      receipts: count('receipts'),
      documents,
      metrics: {
        ...totals,
        average_ms: totals.requests ? Math.round(totals.total_ms / totals.requests) : 0,
      },
      hours: metrics,
      backups: {
        status: 'not_active',
        message:
          'Destination and credentials prepared. Automated backups and recovery verification are pending.',
      },
      audit: this.db.all(
        "SELECT action,created_at FROM audit_log WHERE action LIKE 'admin.%' ORDER BY created_at DESC LIMIT 20",
      ),
    };
    this.db.audit(session.owner_id, 'admin.dashboard_viewed', session.owner_id);
    return result;
  }
}
