import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, today } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
import { Administration } from '../backend/admin.mjs';
import { createApp } from '../backend/server.mjs';

const password = 'Administrator controls test password';

test('suspension preserves saved records exactly and reactivation continues rent from the previous coverage end', async () => {
  const { ledger: l, accounts, admin, actor, target } = await fixture();
  try {
    const property = l.create(target.id, 'properties', {
      name: 'Continuity Court',
      address: 'Kampala',
      district: 'Kampala',
    }).id;
    const unit = l.create(target.id, 'units', {
      property_id: property,
      number: '001',
      rent: 60000,
    }).id;
    const tenant = l.create(target.id, 'tenants', {
      name: 'Continuity Tenant',
      phone: '+256700000002',
      unit_id: unit,
      start_date: today(),
    });
    const receipt = l.pay(target.id, {
      tenancy_id: tenant.tenancy_id,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'before-suspension',
    });
    const tables = [
      'properties',
      'units',
      'tenants',
      'tenancies',
      'payments',
      'charges',
      'receipts',
      'allocations',
    ];
    const snapshot = () =>
      Object.fromEntries(tables.map((t) => [t, l.all(`SELECT * FROM ${t} ORDER BY id`)]));
    const before = snapshot();
    const change = (action) =>
      admin.accountAction(
        actor.session,
        target.id,
        { action, reason: 'Continuity verification', password },
        'admin',
      );
    await change('suspend');
    assert.deepEqual(snapshot(), before);
    assert.equal(accounts.session(accounts.cookie(target.token)), null);
    await assert.rejects(
      accounts.login({ email: 'landlord@example.test', password }, 'landlord'),
      /suspended/,
    );
    await change('reactivate');
    assert.deepEqual(snapshot(), before);
    const login = await accounts.login({ email: 'landlord@example.test', password }, 'landlord');
    assert.ok(accounts.session(accounts.cookie(login.token)));
    assert.equal(
      l.suggestRentPeriod(target.id, tenant.tenancy_id).previous_period_end,
      receipt.period_end,
    );
    const next = l.pay(target.id, {
      tenancy_id: tenant.tenancy_id,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'after-reactivation',
    });
    assert.equal(next.period_start, receipt.period_end);
    assert.equal(l.one('SELECT COUNT(*) n FROM receipts WHERE owner_id=?', target.id).n, 2);
  } finally {
    l.db.close();
  }
});
async function fixture(operations = {}) {
  const ledger = new Ledger(),
    mail = [];
  const accounts = new Accounts(ledger, { sendMail: async (m) => mail.push(m) });
  const add = async (email, name = 'Owner') => {
    const result = await accounts.register(
      { email, name, phone: '+256700000001', password },
      email,
    );
    return {
      id: result.profile.id,
      token: result.token,
      session: accounts.session(accounts.cookie(result.token)),
    };
  };
  const actor = await add('admin@example.test', 'Administrator');
  const target = await add('landlord@example.test', 'Sample Landlord');
  const otherAdmin = await add('backup-admin@example.test', 'Backup Administrator');
  const admin = new Administration(
    ledger,
    accounts,
    { ADMIN_EMAILS: 'admin@example.test,backup-admin@example.test' },
    operations,
  );
  await admin.challenge(actor.session, 'admin');
  admin.verify(actor.session, mail.at(-1).text.match(/\b\d{8}\b/)[0], 'admin');
  return { ledger, accounts, admin, actor, target, otherAdmin };
}

test('landlord directory is paginated, literal-searchable and excludes private records and credentials', async () => {
  const { ledger, admin, actor, target } = await fixture();
  try {
    assert.throws(() => admin.landlords(target.session), /Verify/);
    const result = admin.landlords(actor.session, { q: 'sample', page: '1', limit: '1' });
    assert.equal(result.total, 1);
    assert.equal(result.items[0].id, target.id);
    assert.equal(result.items[0].status, 'active');
    assert.equal(result.items[0].protected, false);
    for (const key of ['password_hash', 'snapshot', 'notes', 'object_key', 'token_hash'])
      assert.equal(key in result.items[0], false);
    assert.equal(admin.landlords(actor.session, { q: '%' }).total, 0);
    const first = admin.landlords(actor.session, { limit: '1' }),
      second = admin.landlords(actor.session, { limit: '1', page: '2' });
    assert.equal(first.total, 1);
    assert.equal(first.pages, 1);
    assert.equal(first.items[0].id, target.id);
    assert.equal(second.items.length, 0);
    assert.throws(() => admin.landlords(actor.session, { limit: 100 }), /Invalid/);
    assert.throws(() => admin.landlords(actor.session, { page: -1 }), /Invalid/);
    assert.throws(() => admin.landlords(actor.session, { q: 'a'.repeat(101) }), /shorter/);
  } finally {
    ledger.db.close();
  }
});

test('account controls require password and reason, protect administrators, and enforce suspension persistently', async () => {
  const { ledger, accounts, admin, actor, target, otherAdmin } = await fixture();
  try {
    const change = (id, action, extras = {}) =>
      admin.accountAction(
        actor.session,
        id,
        { action, reason: 'Support investigation', password, ...extras },
        'admin',
      );
    await assert.rejects(change(target.id, 'suspend', { reason: 'bad' }), /reason/);
    await assert.rejects(
      change(target.id, 'suspend', { password: 'incorrect' }),
      /password is incorrect/,
    );
    for (const action of ['suspend', 'reactivate', 'revoke_sessions']) {
      await assert.rejects(change(actor.id, action), /protected/);
      await assert.rejects(change(otherAdmin.id, action), /protected/);
    }
    assert.ok(accounts.session(accounts.cookie(target.token)));
    await change(target.id, 'suspend');
    assert.equal(accounts.session(accounts.cookie(target.token)), null);
    await assert.rejects(
      accounts.login({ email: 'landlord@example.test', password }, 'landlord'),
      /suspended/,
    );
    assert.throws(() => accounts.createSession(target.id), /suspended/);
    const freshAccounts = new Accounts(ledger);
    assert.equal(freshAccounts.isSuspended(target.id), true);
    const list = admin.landlords(actor.session, { status: 'suspended' });
    assert.equal(list.total, 1);
    assert.equal(list.items[0].suspension_reason, 'Support investigation');
    assert.equal(admin.overview(actor.session).suspended_landlords, 1);
    await change(target.id, 'reactivate');
    assert.equal(
      accounts.session(accounts.cookie(target.token)),
      null,
      'reactivation must not resurrect old sessions',
    );
    const login = await accounts.login({ email: 'landlord@example.test', password }, 'landlord');
    assert.ok(accounts.session(accounts.cookie(login.token)));
    await change(target.id, 'revoke_sessions');
    assert.equal(accounts.session(accounts.cookie(login.token)), null);
    assert.equal(freshAccounts.isSuspended(target.id), false);
    const audit = ledger.all(
      "SELECT action,details FROM audit_log WHERE action LIKE 'admin.account_%'",
    );
    assert.deepEqual(
      audit.map((x) => x.action),
      ['admin.account_suspend', 'admin.account_reactivate', 'admin.account_revoke_sessions'],
    );
    assert.ok(audit.every((x) => !x.details.includes(password)));
  } finally {
    ledger.db.close();
  }
});

test('backup and demo operations enforce session verification and backup password reauthentication', async () => {
  let runs = 0;
  const { ledger, admin, actor, target } = await fixture({
    backupStatus: () => ({
      status: 'ready',
      last_success: '2026-11-01T00:00:00Z',
      scheduled: true,
    }),
    runBackup: async () => {
      runs++;
      return { ok: true, started: true };
    },
    demoReview: () => ({ available: true, candidates: [] }),
  });
  try {
    assert.throws(() => admin.backupStatus(target.session), /Verify/);
    assert.throws(() => admin.demoReview(target.session), /Verify/);
    await assert.rejects(admin.runBackup(actor.session, { password: 'bad' }, 'admin'), /password/);
    assert.equal(runs, 0);
    assert.equal(admin.backupStatus(actor.session).status, 'ready');
    assert.deepEqual(await admin.runBackup(actor.session, { password }, 'admin'), {
      ok: true,
      started: true,
    });
    assert.equal(runs, 1);
    ledger.run('DELETE FROM sessions WHERE token_hash=?', actor.session.tokenHash);
    await assert.rejects(admin.runBackup(actor.session, { password }, 'admin'), /Verify/);
    assert.throws(() => admin.landlords(actor.session), /Verify/);
  } finally {
    ledger.db.close();
  }
});

test('HTTP suspension blocks existing bearer sessions and login, without deleting landlord data', async () => {
  const ledger = new Ledger(),
    mail = [];
  const server = createApp(ledger, null, {
    env: { ADMIN_EMAILS: 'admin@example.test' },
    sendMail: async (m) => mail.push(m),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const call = (path, token = '', body) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    const register = async (email) => {
      const r = await call('mobile/register', '', {
        email,
        name: 'HTTP Owner',
        phone: '+256700000001',
        password,
      });
      assert.equal(r.status, 200);
      return r.json();
    };
    const actor = await register('admin@example.test'),
      target = await register('landlord@example.test');
    assert.equal((await call('admin/landlords', target.token)).status, 403);
    await call('admin/challenge', actor.token, {});
    await call('admin/verify', actor.token, { code: mail.at(-1).text.match(/\b\d{8}\b/)[0] });
    const body = { action: 'suspend', reason: 'HTTP security test', password };
    assert.equal(
      (await call(`admin/landlords/${target.profile.id}/action`, target.token, body)).status,
      403,
    );
    assert.equal(
      (await call(`admin/landlords/${target.profile.id}/action`, actor.token, body)).status,
      200,
    );
    assert.equal((await call('portfolio', target.token)).status, 401);
    assert.equal(
      (await call('mobile/login', '', { email: 'landlord@example.test', password })).status,
      403,
    );
    assert.equal(ledger.one('SELECT COUNT(*) n FROM landlords').n, 2);
    const directory = await (await call('admin/landlords?status=suspended', actor.token)).json();
    assert.equal(directory.total, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ledger.db.close();
  }
});
