import { randomInt, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash } from './ledger.mjs';
import { verifyPassword } from './auth.mjs';

const deny = (message, status = 403) => Object.assign(new Error(message), { status });
export class Administration {
  constructor(ledger, accounts, env, operations = {}) {
    this.db = ledger;
    this.accounts = accounts;
    this.operations = operations;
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
    ledger.db.exec(
      `CREATE TABLE IF NOT EXISTS system_administrators(owner_id TEXT PRIMARY KEY REFERENCES landlords(id));CREATE TABLE IF NOT EXISTS admin_recovery_codes(code_hash TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS admin_email_changes(owner_id TEXT PRIMARY KEY,new_email TEXT NOT NULL,token_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);`,
    );
  }
  isAdmin(owner) {
    if (!this.db.one('SELECT owner_id FROM system_administrators LIMIT 1')) {
      for (const email of this.allowed) {
        const p = this.db.one(
          'SELECT id FROM landlords WHERE lower(email)=? AND email_verified=1',
          email,
        );
        if (p) this.db.run('INSERT OR IGNORE INTO system_administrators VALUES(?)', p.id);
      }
    }
    return Boolean(
      this.db.one('SELECT owner_id FROM system_administrators WHERE owner_id=?', owner),
    );
  }
  eligible(owner) {
    const p = this.accounts.publicProfile(owner);
    return Boolean(p?.email_verified && this.isAdmin(owner) && !this.accounts.isSuspended(owner));
  }
  async recoveryCodes(session, body, ip) {
    await this.requirePassword(session, body.password, ip);
    const codes = Array.from({ length: 8 }, () =>
      randomBytes(16)
        .toString('hex')
        .match(/.{1,8}/g)
        .join('-'),
    );
    this.db.transaction(() => {
      this.db.run('DELETE FROM admin_recovery_codes WHERE owner_id=?', session.owner_id);
      for (const code of codes)
        this.db.run(
          'INSERT INTO admin_recovery_codes VALUES(?,?,?)',
          hash(code),
          session.owner_id,
          new Date().toISOString(),
        );
      this.db.audit(session.owner_id, 'admin.recovery_codes_replaced', session.owner_id);
    });
    return { codes };
  }
  async useRecovery(session, body, ip) {
    if (!this.eligible(session.owner_id)) throw deny('Administrator access is required');
    this.accounts.limit('admin-offline-recovery', ip, session.owner_id);
    const profile = this.db.one('SELECT password_hash FROM landlords WHERE id=?', session.owner_id);
    if (!(await verifyPassword(body.password, profile.password_hash)))
      throw deny('Password or recovery code is incorrect', 401);
    const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
    this.db.transaction(() => {
      const row = this.db.one(
        'SELECT code_hash FROM admin_recovery_codes WHERE code_hash=? AND owner_id=?',
        hash(code),
        session.owner_id,
      );
      if (!row) throw deny('Password or recovery code is incorrect', 401);
      this.db.run('DELETE FROM admin_recovery_codes WHERE code_hash=?', row.code_hash);
      this.db.run(
        'INSERT INTO admin_verifications VALUES(?,NULL,?,0,?,0) ON CONFLICT(session_hash) DO UPDATE SET code_hash=NULL,verified_until=excluded.verified_until',
        session.tokenHash,
        Date.now(),
        Math.min(Date.now() + 30 * 60000, session.expires_at),
      );
      this.db.audit(session.owner_id, 'admin.offline_recovery_used', session.owner_id);
    });
    return { ok: true };
  }
  async requestEmailChange(session, body, ip) {
    await this.requirePassword(session, body.password, ip);
    if (!this.accounts.sendMail) throw deny('Email service is unavailable', 503);
    this.accounts.limit('admin-email-change', ip, session.owner_id);
    const email = this.accounts.email(body.email);
    if (this.db.one('SELECT id FROM landlords WHERE email=? AND id<>?', email, session.owner_id))
      throw deny('Email is already in use', 409);
    const code = String(randomInt(10000000, 100000000));
    await this.accounts.sendMail({
      to: email,
      subject: 'Verify your new Nyumba administrator email',
      text: `Your email-change code is ${code}. It expires in 10 minutes. If you did not request this change, ignore it.`,
    });
    this.db.run(
      'INSERT INTO admin_email_changes VALUES(?,?,?,?,0) ON CONFLICT(owner_id) DO UPDATE SET new_email=excluded.new_email,token_hash=excluded.token_hash,expires_at=excluded.expires_at,attempts=0',
      session.owner_id,
      email,
      hash(code),
      Date.now() + 600000,
    );
    return { ok: true };
  }
  async confirmEmailChange(session, body, ip) {
    await this.requirePassword(session, body.password, ip);
    this.accounts.limit('admin-email-confirm', ip, session.owner_id);
    const row = this.db.one('SELECT * FROM admin_email_changes WHERE owner_id=?', session.owner_id);
    if (!row || row.expires_at <= Date.now() || row.attempts >= 5)
      throw deny('Request a new email-change code', 401);
    this.db.run(
      'UPDATE admin_email_changes SET attempts=attempts+1 WHERE owner_id=?',
      session.owner_id,
    );
    if (typeof body.code !== 'string' || hash(body.code) !== row.token_hash)
      throw deny('Email-change code is incorrect', 401);
    this.db.transaction(() => {
      this.db.run(
        'UPDATE landlords SET email=?,email_verified=1 WHERE id=?',
        row.new_email,
        session.owner_id,
      );
      this.db.run('DELETE FROM admin_email_changes WHERE owner_id=?', session.owner_id);
      this.db.run(
        'DELETE FROM admin_verifications WHERE session_hash IN (SELECT token_hash FROM sessions WHERE owner_id=?)',
        session.owner_id,
      );
      this.db.run('DELETE FROM sessions WHERE owner_id=?', session.owner_id);
      this.db.run('DELETE FROM account_tokens WHERE owner_id=?', session.owner_id);
      this.db.audit(session.owner_id, 'admin.email_changed', session.owner_id);
    });
    return { ok: true, sign_in_required: true };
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
      verified: Boolean(
        v &&
        v.verified_until > Date.now() &&
        this.db.one(
          'SELECT token_hash FROM sessions WHERE token_hash=? AND owner_id=? AND expires_at>?',
          session.tokenHash,
          session.owner_id,
          Date.now(),
        ),
      ),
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
  requireVerified(session) {
    if (!this.status(session).verified)
      throw Object.assign(deny('Verify your administrator code first', 403), {
        code: 'admin_verification_required',
      });
  }
  async requirePassword(session, password, ip) {
    this.requireVerified(session);
    this.accounts.limit('admin-action-password', ip, session.owner_id);
    const current = this.db.one('SELECT password_hash FROM landlords WHERE id=?', session.owner_id);
    if (!(await verifyPassword(password, current?.password_hash))) {
      this.db.audit(session.owner_id, 'admin.password_rejected', session.owner_id);
      throw deny('Your administrator password is incorrect', 403);
    }
    this.requireVerified(session);
    if (
      this.db.one('SELECT password_hash FROM landlords WHERE id=?', session.owner_id)
        ?.password_hash !== current.password_hash
    )
      throw deny('Your password changed. Sign in and verify again.', 401);
  }
  landlords(session, query = {}) {
    this.requireVerified(session);
    const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
    if (q.length > 100) throw deny('Use a shorter account search', 400);
    const page = Number(query.page ?? 1),
      limit = Number(query.limit ?? 20);
    const status = query.status || 'all';
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 50 ||
      !['all', 'active', 'suspended'].includes(status)
    )
      throw deny('Invalid account list filters', 400);
    const condition = `(?='' OR instr(lower(l.name),?)>0 OR instr(lower(l.email),?)>0 OR instr(lower(COALESCE(e.estate_name,'')),?)>0)
      AND (?='all' OR COALESCE(a.status,'active')=?) AND NOT EXISTS(SELECT 1 FROM system_administrators s WHERE s.owner_id=l.id)`;
    const parameters = [q, q, q, q, status, status];
    const from =
      'FROM landlords l LEFT JOIN estate_profiles e ON e.owner_id=l.id LEFT JOIN account_access a ON a.owner_id=l.id';
    const total = this.db.one(`SELECT COUNT(*) n ${from} WHERE ${condition}`, ...parameters).n;
    const items = this.db
      .all(
        `SELECT l.id,l.name,l.email,l.phone,l.created_at,l.email_verified,
      COALESCE(e.estate_name,l.name) estate_name,COALESCE(a.status,'active') status,
      CASE WHEN a.status='suspended' THEN a.reason ELSE '' END suspension_reason,
      (SELECT COUNT(*) FROM properties WHERE owner_id=l.id) property_count,
      (SELECT COUNT(*) FROM tenants WHERE owner_id=l.id) tenant_count,
      (SELECT COUNT(*) FROM receipts WHERE owner_id=l.id) receipt_count,
      (SELECT COUNT(*) FROM sessions WHERE owner_id=l.id AND expires_at>?) active_sessions
      ${from} WHERE ${condition} ORDER BY l.created_at DESC,l.id LIMIT ? OFFSET ?`,
        Date.now(),
        ...parameters,
        limit,
        (page - 1) * limit,
      )
      .map((row) => ({
        ...row,
        is_admin: this.isAdmin(row.id),
        is_self: row.id === session.owner_id,
        protected: row.id === session.owner_id || this.isAdmin(row.id),
      }));
    this.db.audit(session.owner_id, 'admin.landlords_viewed', session.owner_id, {
      page,
      limit,
      status,
    });
    return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }
  async accountAction(session, targetId, body, ip) {
    this.requireVerified(session);
    const action = body.action,
      reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!['suspend', 'reactivate', 'revoke_sessions'].includes(action))
      throw deny('Unknown administrator action', 400);
    if (reason.length < 5 || reason.length > 500)
      throw deny('Enter a reason between 5 and 500 characters', 400);
    const target = () => {
      const row = this.db.one('SELECT id,email FROM landlords WHERE id=?', targetId);
      if (!row) throw deny('Landlord account was not found', 404);
      if (row.id === session.owner_id || this.isAdmin(row.id))
        throw deny('Administrator accounts are protected from this action', 403);
      return row;
    };
    target();
    await this.requirePassword(session, body.password, ip);
    return this.db.transaction(() => {
      this.requireVerified(session);
      target();
      if (action !== 'revoke_sessions')
        this.db.run(
          `INSERT INTO account_access VALUES(?,?,?,?,?)
        ON CONFLICT(owner_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
          targetId,
          action === 'suspend' ? 'suspended' : 'active',
          reason,
          session.owner_id,
          new Date().toISOString(),
        );
      this.db.run(
        'DELETE FROM admin_verifications WHERE session_hash IN (SELECT token_hash FROM sessions WHERE owner_id=?)',
        targetId,
      );
      this.db.run('DELETE FROM sessions WHERE owner_id=?', targetId);
      this.db.audit(session.owner_id, 'admin.account_' + action, targetId, { reason });
      return { ok: true, id: targetId, action };
    });
  }
  backupStatus(session) {
    this.requireVerified(session);
    return (
      this.operations.backupStatus?.() || {
        status: 'not_active',
        last_success: null,
        last_error: null,
        last_verified: null,
        scheduled: false,
        message: 'Automated backups and recovery verification are pending.',
      }
    );
  }
  async runBackup(session, body, ip) {
    await this.requirePassword(session, body.password, ip);
    if (!this.operations.runBackup) throw deny('Backup service is not configured', 503);
    this.db.audit(session.owner_id, 'admin.backup_requested', session.owner_id);
    return this.operations.runBackup();
  }
  demoReview(session) {
    this.requireVerified(session);
    return (
      this.operations.demoReview?.() || {
        available: false,
        candidates: [],
        message: 'Demo review is not configured. No records have been removed.',
      }
    );
  }
  overview(session) {
    this.requireVerified(session);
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
      landlords: this.db.one(
        'SELECT COUNT(*) n FROM landlords WHERE id NOT IN (SELECT owner_id FROM system_administrators)',
      ).n,
      active_landlords: this.db.one(
        'SELECT COUNT(DISTINCT owner_id) n FROM sessions WHERE expires_at>? AND owner_id NOT IN (SELECT owner_id FROM system_administrators)',
        Date.now(),
      ).n,
      properties: count('properties'),
      tenant_records: count('tenants'),
      receipts: count('receipts'),
      documents: documents ? { ...documents, ...(this.operations.storageStatus?.() || {}) } : null,
      suspended_landlords: this.db.one(
        "SELECT COUNT(*) n FROM account_access WHERE status='suspended'",
      ).n,
      metrics: {
        ...totals,
        average_ms: totals.requests ? Math.round(totals.total_ms / totals.requests) : 0,
      },
      hours: metrics,
      backups: this.backupStatus(session),
      audit: this.db.all(
        "SELECT action,created_at FROM audit_log WHERE action LIKE 'admin.%' ORDER BY created_at DESC LIMIT 20",
      ),
    };
    this.db.audit(session.owner_id, 'admin.dashboard_viewed', session.owner_id);
    return result;
  }
}
