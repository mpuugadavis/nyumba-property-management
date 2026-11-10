import { randomBytes } from 'node:crypto';
import { hash, today } from './ledger.mjs';
import { passwordHash, verifyPassword } from './auth.mjs';
import { seal, unseal } from '../cloud/backup-format.mjs';
import { planAccess } from './plan-policy.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
// Browsers cap persistent cookies. Renew this cookie on every valid request;
// the server session itself is bounded by the tenancy, not an elapsed timer.
const COOKIE_SECONDS = 400 * 86400;
export class TenantPortal {
  constructor(ledger, accounts, env, secure) {
    Object.assign(this, { db: ledger, accounts, env, secure });
    this.db.transaction(() => {
      if (!this.db.one('SELECT version FROM tenant_session_policy WHERE version=1')) {
        this.db.run('DELETE FROM tenant_sessions WHERE expires_at>0 AND expires_at<=?', Date.now());
        for (const a of this.db.all(
          'SELECT DISTINCT a.tenant_id,a.owner_id FROM tenant_accounts a JOIN tenant_sessions s ON s.tenant_id=a.tenant_id',
        ))
          this.refreshSessions(a.tenant_id, a.owner_id);
        this.db.run('INSERT INTO tenant_session_policy VALUES(1)');
      }
    });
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
  ongoing(id, owner) {
    return Boolean(
      this.db.one(
        "SELECT n.id FROM tenancies n WHERE n.tenant_id=? AND n.owner_id=? AND n.cancelled_at IS NULL AND (n.end_date IS NULL OR n.end_date>?) AND NOT EXISTS(SELECT 1 FROM tenant_lifecycle l WHERE l.tenant_id=n.tenant_id AND l.state<>'active') LIMIT 1",
        id,
        owner,
        today(),
      ),
    );
  }
  graceEnd(id, owner) {
    const row = this.db.one(
      "SELECT portal_until FROM tenant_lifecycle WHERE tenant_id=? AND owner_id=? AND state='archived'",
      id,
      owner,
    );
    return row?.portal_until ? Date.parse(row.portal_until + 'T00:00:00+03:00') : 0;
  }
  canAccess(id, owner) {
    return this.ongoing(id, owner) || this.graceEnd(id, owner) > Date.now();
  }
  checkAccess(id, owner) {
    if (!planAccess(this.db, owner).tenant_portal)
      throw fail(
        'The landlord’s current plan does not include the tenant portal. Contact your landlord for receipts.',
        403,
      );
    this.checkTenant(id, owner);
    if (!this.canAccess(id, owner))
      throw fail(
        'Your tenant portal access has ended. Contact your landlord for your records.',
        403,
      );
  }
  sessionEnd(id, owner) {
    const grace = this.graceEnd(id, owner);
    if (grace) return grace;
    const rentals = this.db.all(
      'SELECT end_date FROM tenancies WHERE tenant_id=? AND owner_id=? AND cancelled_at IS NULL AND (end_date IS NULL OR end_date>?)',
      id,
      owner,
      today(),
    );
    return rentals.some((r) => !r.end_date)
      ? 0
      : rentals.length
        ? Date.parse(
            rentals
              .map((r) => r.end_date)
              .sort()
              .at(-1) + 'T00:00:00+03:00',
          )
        : Date.now();
  }
  refreshSessions(id, owner) {
    this.db.run(
      'DELETE FROM tenant_sessions WHERE tenant_id=? AND expires_at>0 AND expires_at<=?',
      id,
      Date.now(),
    );
    if (!this.canAccess(id, owner)) {
      this.db.run('DELETE FROM tenant_sessions WHERE tenant_id=?', id);
      this.db.run('DELETE FROM tenant_invitations WHERE tenant_id=?', id);
    } else
      this.db.run(
        'UPDATE tenant_sessions SET expires_at=? WHERE tenant_id=?',
        this.sessionEnd(id, owner),
        id,
      );
  }
  issue(owner, id) {
    if (!this.available())
      throw fail('Tenant setup is unavailable. Contact the system administrator.', 503);
    this.checkTenant(id, owner);
    const first = this.firstReceipt(owner, id);
    if (!first) throw fail('Record the tenant’s first rent payment before issuing access');
    this.checkAccess(id, owner);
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
    if (!this.available() || !planAccess(this.db, owner).tenant_portal) return record;
    const p = this.db.owned('payments', record.payment_id, owner),
      rental = this.db.owned('tenancies', p.tenancy_id, owner);
    if (
      !this.db.one('SELECT tenant_id FROM tenant_accounts WHERE tenant_id=?', rental.tenant_id) &&
      this.ongoing(rental.tenant_id, owner) &&
      this.firstReceipt(owner, rental.tenant_id) === record.id
    ) {
      this.issue(owner, rental.tenant_id);
    }
    return this.decorate(owner, record);
  }
  decorate(owner, record) {
    if (!planAccess(this.db, owner).tenant_portal) return record;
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
      available: this.available() && planAccess(this.db, owner).tenant_portal,
      plan_enabled: planAccess(this.db, owner).tenant_portal,
      active_tenancy: this.ongoing(id, owner),
      portal_access: this.canAccess(id, owner),
      portal_until:
        this.db.one(
          'SELECT portal_until FROM tenant_lifecycle WHERE tenant_id=? AND owner_id=?',
          id,
          owner,
        )?.portal_until || null,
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
    this.checkAccess(row.tenant_id, row.owner_id);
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
      this.checkAccess(row.tenant_id, row.owner_id);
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
      'SELECT a.tenant_id id,a.account_ref,t.name,t.phone,l.name landlord_name,COALESCE(e.estate_name,l.name) estate_name FROM tenant_accounts a JOIN tenants t ON t.id=a.tenant_id AND t.owner_id=a.owner_id JOIN landlords l ON l.id=a.owner_id LEFT JOIN estate_profiles e ON e.owner_id=a.owner_id WHERE a.tenant_id=?',
      id,
    );
    return { ...p, role: 'tenant' };
  }
  newSession(id) {
    const token = randomBytes(32).toString('hex');
    this.db.run(
      'INSERT INTO tenant_sessions VALUES(?,?,?)',
      hash(token),
      id,
      this.sessionEnd(
        id,
        this.db.one('SELECT owner_id FROM tenant_accounts WHERE tenant_id=?', id).owner_id,
      ),
    );
    return token;
  }
  cookie(token, clear = false) {
    return `nyumba_tenant_session=${clear ? '' : token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : COOKIE_SECONDS}${this.secure ? '; Secure' : ''}`;
  }
  session(cookie = '') {
    const token = (cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('nyumba_tenant_session='))
      ?.slice(22);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = this.db.one(
      "SELECT s.token_hash,s.expires_at,a.tenant_id,a.owner_id FROM tenant_sessions s JOIN tenant_accounts a ON a.tenant_id=s.tenant_id WHERE s.token_hash=? AND (s.expires_at=0 OR s.expires_at>?) AND a.password_hash IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tenant_lifecycle l WHERE l.tenant_id=a.tenant_id AND l.state='personal_details_removed')",
      hash(token),
      Date.now(),
    );
    if (row && !this.canAccess(row.tenant_id, row.owner_id)) {
      this.refreshSessions(row.tenant_id, row.owner_id);
      return null;
    }
    return row ? { ...row, token } : null;
  }
  async login(body, ip) {
    const supplied = body.identifier ?? body.name ?? body.account_ref;
    const identifier = typeof supplied === 'string' ? supplied.trim().replace(/\s+/g, ' ') : '';
    this.accounts.limit('tenant-login', ip, identifier.toLowerCase());
    const incorrect = () =>
      fail(
        'Name, phone number or password is incorrect. You can also use your tenant account reference.',
        401,
      );
    if (!identifier || identifier.length > 200) throw incorrect();
    let a;
    if (/^T-[A-F0-9]{16}$/i.test(identifier)) {
      a = this.db.one(
        'SELECT * FROM tenant_accounts WHERE account_ref=?',
        identifier.toUpperCase(),
      );
    } else {
      // Exact full-name matching only. Never expose a directory or choose the first
      // matching person. SQL uses the same normalization in Node and workerd SQLite.
      let nameSql = "replace(replace(replace(t.name,char(9),' '),char(10),' '),char(13),' ')";
      for (let i = 0; i < 8; i++) nameSql = `replace(${nameSql},'  ',' ')`;
      let sql = `SELECT a.* FROM tenant_accounts a JOIN tenants t ON t.id=a.tenant_id AND t.owner_id=a.owner_id WHERE trim(${nameSql})=? COLLATE NOCASE AND a.password_hash IS NOT NULL AND a.activated_at IS NOT NULL`;
      const params = [identifier];
      if (body.phone !== undefined && body.phone !== '') {
        if (typeof body.phone !== 'string' || body.phone.length > 40) throw incorrect();
        const digits = body.phone.replace(/[+\s()-]/g, '');
        const national = /^256\d{9}$/.test(digits)
          ? digits.slice(3)
          : /^0\d{9}$/.test(digits)
            ? digits.slice(1)
            : /^\d{9}$/.test(digits)
              ? digits
              : '';
        if (!national) throw incorrect();
        const phoneSql =
          "replace(replace(replace(replace(replace(t.phone,'+',''),' ',''),'-',''),'(',''),')','')";
        sql += ` AND ${phoneSql} IN (?,?,?)`;
        params.push('256' + national, '0' + national, national);
      }
      const matches = this.db.all(sql + ' LIMIT 2', ...params);
      if (matches.length === 1) a = matches[0];
    }
    const ok = await verifyPassword(body.password, a?.password_hash || undefined);
    if (!a?.password_hash || !ok) throw incorrect();
    if (
      this.db.one('SELECT password_hash FROM tenant_accounts WHERE tenant_id=?', a.tenant_id)
        ?.password_hash !== a.password_hash
    )
      throw fail('Your password has changed. Please sign in again.', 401);
    this.checkAccess(a.tenant_id, a.owner_id);
    return { profile: this.profile(a.tenant_id), token: this.newSession(a.tenant_id) };
  }
  logout(cookie) {
    const s = this.session(cookie);
    if (s) this.db.run('DELETE FROM tenant_sessions WHERE token_hash=?', s.token_hash);
  }
  receipt(session, id) {
    this.checkAccess(session.tenant_id, session.owner_id);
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
    this.checkAccess(session.tenant_id, session.owner_id);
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
      'SELECT n.id,n.start_date,COALESCE(n.cancelled_at,n.end_date) end_date,n.cancelled_at,u.number unit,p.name property FROM tenancies n JOIN units u ON u.id=n.unit_id JOIN properties p ON p.id=u.property_id WHERE n.tenant_id=? AND n.owner_id=? AND u.owner_id=? AND p.owner_id=?',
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
