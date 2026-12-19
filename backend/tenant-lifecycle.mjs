import { randomInt } from 'node:crypto';
import { hash, today, addMonths } from './ledger.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
export class TenantLifecycle {
  constructor(db, accounts, documents) {
    Object.assign(this, { db, accounts, documents });
    db.db.exec(
      `CREATE TABLE IF NOT EXISTS tenant_lifecycle(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),owner_id TEXT NOT NULL,state TEXT NOT NULL);CREATE TABLE IF NOT EXISTS tenant_delete_codes(tenant_id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,session_hash TEXT NOT NULL,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL,requested_at INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS tenant_lifecycle_owner_tenant ON tenant_lifecycle(owner_id,tenant_id);`,
    );
    for (const column of ['archived_at', 'portal_until']) {
      if (!db.all('PRAGMA table_info(tenant_lifecycle)').some((c) => c.name === column))
        db.db.exec(`ALTER TABLE tenant_lifecycle ADD COLUMN ${column} TEXT`);
    }
    // Older releases could leave an archived tenant's open tenancy behind.
    // Repair that state before a new tenancy can hit the overlap trigger.
    this.repairArchivedTenancies();
  }
  repairArchivedTenancies() {
    const ended = today();
    const stale = this.db.all(
      `SELECT n.id, n.owner_id, n.tenant_id, n.start_date
       FROM tenancies n
       JOIN tenant_lifecycle l ON l.tenant_id=n.tenant_id AND l.owner_id=n.owner_id
       WHERE l.state<>'active'
         AND n.cancelled_at IS NULL
         AND (n.end_date IS NULL OR n.end_date>?)`,
      ended,
    );
    for (const rental of stale) {
      this.db.transaction(() => {
        if (rental.start_date < ended) {
          this.db.endTenancy(rental.owner_id, rental.id, ended);
          return;
        }
        this.db.run(
          'UPDATE tenancies SET cancelled_at=? WHERE id=? AND owner_id=? AND cancelled_at IS NULL',
          ended,
          rental.id,
          rental.owner_id,
        );
        for (const charge of this.db.openCharges(rental.owner_id, rental.id)) {
          if (charge.balance === charge.amount)
            this.db.run(
              'INSERT OR IGNORE INTO charge_voids VALUES(?,?,?,?)',
              charge.id,
              rental.owner_id,
              'Room booking cancelled when tenant was archived',
              new Date().toISOString(),
            );
        }
        this.db.audit(rental.owner_id, 'tenancy.cancelled', rental.id, {
          cancelled_at: ended,
          reason: 'repair archived tenant occupancy',
        });
      });
    }
    return stale.length;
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
    return this.db.transaction(() => {
      const ended = today(),
        portalUntil = addMonths(ended, 3);
      const rentals = this.db.all(
        'SELECT * FROM tenancies WHERE owner_id=? AND tenant_id=? AND cancelled_at IS NULL AND (end_date IS NULL OR end_date>?)',
        owner,
        id,
        ended,
      );
      for (const rental of rentals) {
        if (rental.start_date < ended) this.db.endTenancy(owner, rental.id, ended);
        else {
          this.db.run(
            'UPDATE tenancies SET cancelled_at=? WHERE id=? AND owner_id=?',
            ended,
            rental.id,
            owner,
          );
          for (const charge of this.db.openCharges(owner, rental.id)) {
            if (charge.balance === charge.amount)
              this.db.run(
                'INSERT INTO charge_voids VALUES(?,?,?,?)',
                charge.id,
                owner,
                'Room booking cancelled when tenant was archived',
                new Date().toISOString(),
              );
          }
          this.db.audit(owner, 'tenancy.cancelled', rental.id, { cancelled_at: ended });
        }
      }
      this.db.run(
        "INSERT INTO tenant_lifecycle(tenant_id,owner_id,state,archived_at,portal_until) VALUES(?,?,'archived',?,?)",
        id,
        owner,
        ended,
        portalUntil,
      );
      this.db.audit(owner, 'tenant.archived', id, {
        portal_until: portalUntil,
        assignments_ended: rentals.length,
      });
      return { ok: true, portal_until: portalUntil };
    });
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
