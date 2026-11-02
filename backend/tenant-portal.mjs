import { randomBytes } from 'node:crypto';
import { hash } from './ledger.mjs';
import { passwordHash, verifyPassword } from './auth.mjs';
import { seal, unseal } from '../cloud/backup-format.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
const SESSION_MS = 30 * 86400000;
export class TenantPortal {
  constructor(ledger, accounts, env, secure) {
    Object.assign(this, { db: ledger, accounts, env, secure });
  }
  available() {
    return Boolean(this.env.CLOUD_BACKUP_PUBLIC_KEY && this.env.CLOUD_BACKUP_PRIVATE_KEY);
  }
  cleanCode(code) {
    return typeof code === 'string' ? code.trim().toUpperCase() : '';
  }
  checkTenant(id, owner) {
    const tenant = this.db.owned('tenants', id, owner);
    if (
      this.db.one(
        "SELECT tenant_id FROM tenant_lifecycle WHERE tenant_id=? AND state='personal_details_removed'",
        id,
      )
    )
      throw fail('Tenant access has been removed', 403);
    return tenant;
  }
  firstReceipt(owner, tenant) {
    return this.db.one(
      'SELECT r.id FROM receipts r JOIN payments p ON p.id=r.payment_id JOIN tenancies n ON n.id=p.tenancy_id WHERE n.tenant_id=? AND n.owner_id=? AND p.owner_id=? AND r.owner_id=? ORDER BY p.created_at,p.rowid LIMIT 1',
      tenant,
      owner,
      owner,
      owner,
    )?.id;
  }
  issue(owner, id) {
    if (!this.available())
      throw fail('Tenant setup is unavailable. Contact the system administrator.', 503);
    this.checkTenant(id, owner);
    const first = this.firstReceipt(owner, id);
    if (!first) throw fail('Record the tenant’s first rent payment before issuing access');
    const code =
        'NY-' +
        randomBytes(12)
          .toString('hex')
          .toUpperCase()
          .match(/.{1,4}/g)
          .join('-'),
      expires = Date.now() + 7 * 86400000;
    return this.db.transaction(() => {
      let account = this.db.one(
        'SELECT * FROM tenant_accounts WHERE tenant_id=? AND owner_id=?',
        id,
        owner,
      );
      if (!account) {
        this.db.run(
          'INSERT INTO tenant_accounts VALUES(?,?,?,NULL,NULL,?)',
          id,
          owner,
          'T-' + randomBytes(8).toString('hex').toUpperCase(),
          first,
        );
        account = this.db.one('SELECT * FROM tenant_accounts WHERE tenant_id=?', id);
      }
      this.db.run(
        'INSERT INTO tenant_invitations VALUES(?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET code_hash=excluded.code_hash,encrypted_code=excluded.encrypted_code,expires_at=excluded.expires_at',
        id,
        hash(code),
        seal(Buffer.from(code), this.env.CLOUD_BACKUP_PUBLIC_KEY, 'tenant-invitation:' + id),
        expires,
      );
      this.db.audit(owner, 'tenant.access_code_issued', id);
      return {
        account_ref: account.account_ref,
        code,
        expires_at: new Date(expires).toISOString(),
        reset: !!account.password_hash,
      };
    });
  }
  ensureFirst(owner, record) {
    if (!this.available()) return record;
    const p = this.db.owned('payments', record.payment_id, owner),
      rental = this.db.owned('tenancies', p.tenancy_id, owner);
    if (
      !this.db.one('SELECT tenant_id FROM tenant_accounts WHERE tenant_id=?', rental.tenant_id) &&
      this.firstReceipt(owner, rental.tenant_id) === record.id
    ) {
      this.issue(owner, rental.tenant_id);
    }
    return this.decorate(owner, record);
  }
  decorate(owner, record) {
    const a = this.db.one(
      'SELECT * FROM tenant_accounts WHERE first_receipt_id=? AND owner_id=?',
      record.id,
      owner,
    );
    if (!a) return record;
    const invitation = this.db.one(
      'SELECT * FROM tenant_invitations WHERE tenant_id=? AND expires_at>?',
      a.tenant_id,
      Date.now(),
    );
    let access = {
      account_ref: a.account_ref,
      activated: !!a.password_hash,
      url: this.env.PUBLIC_ORIGIN || '',
    };
    if (invitation && this.available()) {
      access = {
        ...access,
        code: unseal(
          invitation.encrypted_code,
          this.env.CLOUD_BACKUP_PRIVATE_KEY,
          'tenant-invitation:' + a.tenant_id,
        ).toString(),
        expires_at: new Date(invitation.expires_at).toISOString(),
      };
    }
    return { ...record, tenant_access: access };
  }
  status(owner, id) {
    this.checkTenant(id, owner);
    const a = this.db.one(
      'SELECT account_ref,activated_at FROM tenant_accounts WHERE tenant_id=? AND owner_id=?',
      id,
      owner,
    );
    return {
      available: this.available(),
      has_rent_receipt: !!this.firstReceipt(owner, id),
      account_ref: a?.account_ref || null,
      activated: !!a?.activated_at,
    };
  }
  async regenerate(session, id, body, ip) {
    this.checkTenant(id, session.owner_id);
    this.accounts.limit('tenant-code-regenerate', ip, session.owner_id);
    const owner = this.db.one('SELECT password_hash FROM landlords WHERE id=?', session.owner_id);
    if (!(await verifyPassword(body.password, owner.password_hash)))
      throw fail('Your landlord password is incorrect', 403);
    return this.issue(session.owner_id, id);
  }
  invitation(code, ip) {
    code = this.cleanCode(code);
    this.accounts.limit('tenant-setup', ip, hash(code));
    const row = this.db.one(
      'SELECT i.*,a.owner_id,a.account_ref FROM tenant_invitations i JOIN tenant_accounts a ON a.tenant_id=i.tenant_id WHERE i.code_hash=? AND i.expires_at>?',
      hash(code),
      Date.now(),
    );
    if (!row)
      throw fail('This one-use code is invalid or expired. Ask the landlord for a new code.', 401);
    this.checkTenant(row.tenant_id, row.owner_id);
    return row;
  }
  checkSetup(body, ip) {
    const row = this.invitation(body.code, ip);
    return {
      account_ref: row.account_ref,
      tenant_name: this.db.owned('tenants', row.tenant_id, row.owner_id).name,
    };
  }
  async activate(body, ip) {
    const row = this.invitation(body.code, ip);
    if (body.password !== body.confirm_password) throw fail('The passwords do not match');
    const encoded = await passwordHash(body.password);
    return this.db.transaction(() => {
      const valid = this.db.one(
        'SELECT code_hash FROM tenant_invitations WHERE tenant_id=? AND code_hash=? AND expires_at>?',
        row.tenant_id,
        row.code_hash,
        Date.now(),
      );
      if (!valid) throw fail('This code has already been replaced or used', 401);
      this.checkTenant(row.tenant_id, row.owner_id);
      this.db.run(
        'UPDATE tenant_accounts SET password_hash=?,activated_at=? WHERE tenant_id=?',
        encoded,
        new Date().toISOString(),
        row.tenant_id,
      );
      this.db.run('DELETE FROM tenant_invitations WHERE tenant_id=?', row.tenant_id);
      this.db.run('DELETE FROM tenant_sessions WHERE tenant_id=?', row.tenant_id);
      const token = this.newSession(row.tenant_id);
      this.db.audit(row.owner_id, 'tenant.portal_activated', row.tenant_id);
      return { profile: this.profile(row.tenant_id), token };
    });
  }
  profile(id) {
    const p = this.db.one(
      'SELECT a.tenant_id id,a.account_ref,t.name FROM tenant_accounts a JOIN tenants t ON t.id=a.tenant_id WHERE a.tenant_id=?',
      id,
    );
    return { ...p, role: 'tenant' };
  }
  newSession(id) {
    const token = randomBytes(32).toString('hex');
    this.db.run('DELETE FROM tenant_sessions WHERE expires_at<?', Date.now());
    this.db.run(
      'INSERT INTO tenant_sessions VALUES(?,?,?)',
      hash(token),
      id,
      Date.now() + SESSION_MS,
    );
    return token;
  }
  cookie(token, clear = false) {
    return `nyumba_tenant_session=${clear ? '' : token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : SESSION_MS / 1000}${this.secure ? '; Secure' : ''}`;
  }
  session(cookie = '') {
    const token = (cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('nyumba_tenant_session='))
      ?.slice(22);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = this.db.one(
      "SELECT s.token_hash,s.expires_at,a.tenant_id,a.owner_id FROM tenant_sessions s JOIN tenant_accounts a ON a.tenant_id=s.tenant_id WHERE s.token_hash=? AND s.expires_at>? AND a.password_hash IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tenant_lifecycle l WHERE l.tenant_id=a.tenant_id AND l.state='personal_details_removed')",
      hash(token),
      Date.now(),
    );
    return row || null;
  }
  async login(body, ip) {
    const ref = typeof body.account_ref === 'string' ? body.account_ref.trim().toUpperCase() : '';
    this.accounts.limit('tenant-login', ip, ref);
    const a = this.db.one('SELECT * FROM tenant_accounts WHERE account_ref=?', ref);
    const ok = await verifyPassword(body.password, a?.password_hash || undefined);
    if (!a?.password_hash || !ok)
      throw fail('Tenant account reference or password is incorrect', 401);
    if (
      this.db.one('SELECT password_hash FROM tenant_accounts WHERE tenant_id=?', a.tenant_id)
        ?.password_hash !== a.password_hash
    )
      throw fail('Your password has changed. Please sign in again.', 401);
    this.checkTenant(a.tenant_id, a.owner_id);
    return { profile: this.profile(a.tenant_id), token: this.newSession(a.tenant_id) };
  }
  logout(cookie) {
    const s = this.session(cookie);
    if (s) this.db.run('DELETE FROM tenant_sessions WHERE token_hash=?', s.token_hash);
  }
  receipt(session, id) {
    const row = this.db.one(
      'SELECT r.id FROM receipts r JOIN payments p ON p.id=r.payment_id JOIN tenancies n ON n.id=p.tenancy_id WHERE r.id=? AND r.owner_id=? AND p.owner_id=? AND n.owner_id=? AND n.tenant_id=?',
      id,
      session.owner_id,
      session.owner_id,
      session.owner_id,
      session.tenant_id,
    );
    if (!row) throw fail('Receipt not found', 404);
    const { notes_history, ...r } = this.db.receipt(session.owner_id, id);
    if (r.correction)
      r.correction = {
        replacement_receipt_id: r.correction.replacement_receipt_id,
        reason: 'Replaced by a corrected receipt',
      };
    return r;
  }
  history(session, query = {}) {
    const page = Number(query.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw fail('Invalid page');
    const bindings = [session.tenant_id, session.owner_id, session.owner_id, session.owner_id];
    const from =
      'FROM receipts r JOIN payments p ON p.id=r.payment_id JOIN tenancies n ON n.id=p.tenancy_id WHERE n.tenant_id=? AND n.owner_id=? AND p.owner_id=? AND r.owner_id=?';
    const total = this.db.one('SELECT COUNT(*) n ' + from, ...bindings).n;
    const rows = this.db
      .all(
        'SELECT r.id ' + from + ' ORDER BY p.created_at DESC,r.id LIMIT 20 OFFSET ?',
        ...bindings,
        (page - 1) * 20,
      )
      .map((r) => this.receipt(session, r.id));
    const rentals = this.db.all(
      'SELECT n.id,n.start_date,n.end_date,u.number unit,p.name property FROM tenancies n JOIN units u ON u.id=n.unit_id JOIN properties p ON p.id=u.property_id WHERE n.tenant_id=? AND n.owner_id=? AND u.owner_id=? AND p.owner_id=?',
      session.tenant_id,
      session.owner_id,
      session.owner_id,
      session.owner_id,
    );
    return {
      profile: this.profile(session.tenant_id),
      receipts: rows,
      page,
      pages: Math.max(1, Math.ceil(total / 20)),
      total,
      rentals,
      recorded_balance: rentals.reduce(
        (sum, r) =>
          sum + this.db.openCharges(session.owner_id, r.id).reduce((s, c) => s + c.balance, 0),
        0,
      ),
      message:
        'Balances reflect records posted by your landlord. This portal cannot record or transfer money.',
    };
  }
}
