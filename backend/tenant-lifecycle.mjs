import { randomInt } from 'node:crypto';
import { hash, today } from './ledger.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
export class TenantLifecycle {
  constructor(db, accounts, documents) {
    Object.assign(this, { db, accounts, documents });
    db.db.exec(
      `CREATE TABLE IF NOT EXISTS tenant_lifecycle(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),owner_id TEXT NOT NULL,state TEXT NOT NULL);CREATE TABLE IF NOT EXISTS tenant_delete_codes(tenant_id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,session_hash TEXT NOT NULL,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL,requested_at INTEGER NOT NULL);`,
    );
  }
  state(owner, id) {
    this.db.owned('tenants', id, owner);
    return (
      this.db.one('SELECT state FROM tenant_lifecycle WHERE tenant_id=? AND owner_id=?', id, owner)
        ?.state || 'active'
    );
  }
  archive(owner, id) {
    if (this.state(owner, id) !== 'active')
      throw fail('Tenant is already deleted from the active list');
    if (
      this.db.one(
        'SELECT id FROM tenancies WHERE owner_id=? AND tenant_id=? AND (end_date IS NULL OR end_date>?)',
        owner,
        id,
        today(),
      )
    )
      throw fail(
        'End the tenant’s active or future room assignments first. Rent history will be kept.',
      );
    this.db.run("INSERT INTO tenant_lifecycle VALUES(?,?,'archived')", id, owner);
    this.db.audit(owner, 'tenant.archived', id);
    return { ok: true };
  }
  restore(owner, id) {
    if (this.state(owner, id) !== 'archived') throw fail('Only an archived tenant can be restored');
    this.db.transaction(() => {
      this.db.run('DELETE FROM tenant_lifecycle WHERE tenant_id=?', id);
      this.db.run('DELETE FROM tenant_delete_codes WHERE tenant_id=?', id);
      this.db.audit(owner, 'tenant.restored', id);
    });
    return { ok: true };
  }
  async request(session, id, ip) {
    const owner = session.owner_id;
    if (this.state(owner, id) !== 'archived') throw fail('Archive the tenant first');
    const profile = this.accounts.publicProfile(owner);
    if (!profile.email_verified || !this.accounts.sendMail)
      throw fail('A verified landlord email and working email service are required', 503);
    this.accounts.limit('tenant-delete-send', ip, owner);
    const old = this.db.one('SELECT requested_at FROM tenant_delete_codes WHERE tenant_id=?', id),
      now = Date.now();
    if (old && old.requested_at > now - 60000)
      throw fail('Wait one minute before requesting another code', 429);
    const code = String(randomInt(10000000, 100000000));
    this.db.run(
      'INSERT INTO tenant_delete_codes VALUES(?,?,?,?,?,0,?) ON CONFLICT(tenant_id) DO UPDATE SET owner_id=excluded.owner_id,session_hash=excluded.session_hash,code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0,requested_at=excluded.requested_at',
      id,
      owner,
      session.tokenHash,
      hash(session.tokenHash + ':' + id + ':' + code),
      now + 600000,
      now,
    );
    try {
      await this.accounts.sendMail({
        to: profile.email,
        subject: 'Nyumba — confirm tenant personal-detail removal',
        text: `Your confirmation code is ${code}. It expires in 10 minutes. This removes contact details and ID uploads. Financial records, original receipts and audit history are retained. Never share this code.`,
      });
    } catch {
      this.db.run('DELETE FROM tenant_delete_codes WHERE tenant_id=?', id);
      throw fail('Unable to send confirmation. Retry later.', 503);
    }
    this.db.audit(owner, 'tenant.personal_deletion_requested', id);
    return { ok: true };
  }
  async confirm(session, id, code, ip) {
    const owner = session.owner_id;
    if (this.state(owner, id) !== 'archived') throw fail('Tenant must be archived first');
    this.accounts.limit('tenant-delete-confirm', ip, owner);
    const row = this.db.one(
      'SELECT * FROM tenant_delete_codes WHERE tenant_id=? AND owner_id=? AND session_hash=?',
      id,
      owner,
      session.tokenHash,
    );
    if (!row || row.expires_at <= Date.now() || row.attempts >= 5)
      throw fail('Request a new confirmation code', 401);
    this.db.run('UPDATE tenant_delete_codes SET attempts=attempts+1 WHERE tenant_id=?', id);
    if (
      typeof code !== 'string' ||
      !/^\d{8}$/.test(code) ||
      hash(session.tokenHash + ':' + id + ':' + code) !== row.code_hash
    )
      throw fail('Confirmation code is incorrect', 401);
    for (const doc of this.db.all(
      "SELECT id FROM tenant_documents WHERE owner_id=? AND tenant_id=? AND status!='deleted'",
      owner,
      id,
    ))
      await this.documents.delete(owner, doc.id);
    this.db.transaction(() => {
      if (this.state(owner, id) !== 'archived')
        throw fail('Tenant status changed; deletion stopped');
      const current = this.db.one(
        'SELECT code_hash FROM tenant_delete_codes WHERE tenant_id=? AND session_hash=? AND expires_at>?',
        id,
        session.tokenHash,
        Date.now(),
      );
      if (current?.code_hash !== row.code_hash) throw fail('Request a new confirmation code', 401);
      this.db.run(
        "UPDATE tenants SET name='Removed tenant',phone='',emergency_name='',emergency_phone='',notes='' WHERE id=? AND owner_id=?",
        id,
        owner,
      );
      this.db.run(
        "UPDATE tenant_documents SET name='Removed document' WHERE tenant_id=? AND owner_id=?",
        id,
        owner,
      );
      this.db.run(
        "UPDATE tenant_lifecycle SET state='personal_details_removed' WHERE tenant_id=?",
        id,
      );
      this.db.run('DELETE FROM tenant_delete_codes WHERE tenant_id=?', id);
      this.db.run('DELETE FROM tenant_sessions WHERE tenant_id=?', id);
      this.db.run('DELETE FROM tenant_invitations WHERE tenant_id=?', id);
      this.db.run('UPDATE tenant_accounts SET password_hash=NULL WHERE tenant_id=?', id);
      this.db.audit(owner, 'tenant.personal_details_removed', id, {
        financial_history_retained: true,
      });
    });
    return { ok: true };
  }
}
