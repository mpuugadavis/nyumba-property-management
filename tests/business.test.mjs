import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { BusinessRecords, csvRows } from '../backend/business.mjs';
import { Accounts } from '../backend/auth.mjs';
import { Administration } from '../backend/admin.mjs';
import { Subscriptions, subscriptionState } from '../backend/subscriptions.mjs';
const header = 'property,unit,tenant_name,phone,move_in,track_from,opening_arrears,deposit_held\n';
function fixture() {
  const l = new Ledger();
  for (const owner of ['a', 'b'])
    l.run(
      'INSERT INTO landlords VALUES(?,?,?,?,?,?)',
      owner,
      owner + '@test.example',
      owner,
      '+256700000000',
      'unused',
      new Date().toISOString(),
    );
  const property = l.create('a', 'properties', {
    name: 'Import Court',
    address: 'Kampala',
    district: 'Kampala',
  }).id;
  for (const number of ['001', '002'])
    l.create('a', 'units', { property_id: property, number, rent: 60000 });
  return {
    l,
    b: new BusinessRecords(l),
    csv:
      header +
      `Import Court,001,Existing Tenant,+256700000001,${addMonths(today(), -3)},${addMonths(today(), 1)},30000,100000\n`,
  };
}
test('CSV import previews without financial writes; atomic confirmation carries arrears and held deposits without fake cash', () => {
  const { l, b, csv } = fixture();
  try {
    const p = b.previewImport('a', { csv });
    assert.equal(p.rows.length, 1);
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, 0);
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 0);
    assert.throws(() => b.commitImport('b', { id: p.id, confirm: true }), /not found/);
    const committed = b.commitImport('a', { id: p.id, confirm: true }),
      id = committed.records[0].tenancy_id;
    assert.equal(committed.imported, 1);
    assert.equal(b.commitImport('a', { id: p.id, confirm: true }).replayed, true);
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, 1);
    assert.equal(l.one('SELECT COUNT(*) n FROM receipts').n, 0);
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 0);
    assert.equal(l.portfolio('a').summary.balance, 30000);
    assert.equal(b.depositBalance('a', id), 100000);
    assert.equal(l.portfolio('a').summary.cash, 0);
    const settled = b.settleOpening('a', {
      tenancy_id: id,
      amount: 10000,
      payment_date: today(),
      request_key: 'opening-settlement',
    });
    assert.equal(settled.opening_balance_settlement, true);
    assert.equal(b.openingBalances('a')[0].balance, 20000);
    assert.equal(l.portfolio('a').summary.cash, 10000);
    const rent = l.pay('a', {
      tenancy_id: id,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'new-rent',
    });
    assert.equal(rent.period_start, p.rows[0].track_from);
    assert.equal(b.openingBalances('a')[0].balance, 20000);
    assert.equal(b.depositBalance('a', id), 100000);
    assert.equal(l.one('SELECT payload FROM tenant_imports WHERE id=?', p.id).payload, '');
  } finally {
    l.db.close();
  }
});
test('deposit records are owner-scoped, immutable, replay-safe and cannot refund more than held', () => {
  const { l, b, csv } = fixture();
  try {
    const p = b.previewImport('a', { csv }),
      r = b.commitImport('a', { id: p.id, confirm: true }),
      id = r.records[0].tenancy_id;
    const body = {
      tenancy_id: id,
      kind: 'refund',
      amount: 20000,
      event_date: today(),
      notes: 'Refund already made in cash',
      request_key: 'refund-1',
    };
    assert.equal(b.recordDeposit('a', body).held, 80000);
    assert.equal(b.recordDeposit('a', body).held, 80000);
    assert.throws(() => b.recordDeposit('b', body));
    assert.throws(() => b.recordDeposit('a', { ...body, amount: 1 }), /different/);
    assert.throws(
      () => b.recordDeposit('a', { ...body, amount: 90000, request_key: 'refund-2' }),
      /exceeds/,
    );
    b.recordDeposit('a', {
      ...body,
      kind: 'deduction',
      amount: 30000,
      request_key: 'repair',
      notes: 'Agreed damage deduction',
    });
    assert.equal(b.depositBalance('a', id), 50000);
    assert.equal(l.portfolio('a').summary.cash, 0);
    assert.throws(() => l.run('DELETE FROM deposit_events'), /immutable/);
  } finally {
    l.db.close();
  }
});
test('CSV validation rejects duplicate units, bad dates and partial imports after occupancy changes', () => {
  const { l, b, csv } = fixture();
  try {
    assert.equal(
      csvRows(
        header + '"Court, East",001,"Tenant ""Name""",0700000000,2026-01-01,2026-12-01,0,0',
      )[1][0],
      'Court, East',
    );
    assert.throws(() => b.previewImport('a', { csv: csv + csv.split('\n')[1] }), /more than once/);
    assert.throws(() => b.previewImport('a', { csv: csv.replace('30000', '-1') }), /non-negative/);
    assert.throws(
      () => b.previewImport('a', { csv: csv.replace(addMonths(today(), -3), 'not-a-date') }),
      /date/,
    );
    const p = b.previewImport('a', { csv });
    const unit = l.one("SELECT id FROM units WHERE number='001'");
    l.create('a', 'tenants', {
      name: 'New occupant',
      phone: '0700000000',
      unit_id: unit.id,
      start_date: today(),
    });
    assert.throws(() => b.commitImport('a', { id: p.id, confirm: true }), /overlapping/);
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, 1);
    assert.equal(l.one('SELECT COUNT(*) n FROM deposit_events').n, 0);
  } finally {
    l.db.close();
  }
});
test('subscription tracking requires admin verification/password and expiry preserves landlord access and records', async () => {
  const l = new Ledger(),
    mail = [],
    password = 'Subscription tracking test password';
  const accounts = new Accounts(l, { sendMail: async (m) => mail.push(m) });
  const add = (email) =>
    accounts.register({ email, name: 'Owner', phone: '0700000000', password }, email);
  const actor = await add('admin@example.test'),
    landlord = await add('owner@example.test'),
    admin = new Administration(l, accounts, { ADMIN_EMAILS: 'admin@example.test' }),
    subscriptions = new Subscriptions(l, admin),
    session = accounts.session(accounts.cookie(actor.token));
  try {
    await admin.challenge(session, 'admin');
    admin.verify(session, mail.at(-1).text.match(/\b\d{8}\b/)[0], 'admin');
    const body = {
      plan: 'Nyumba Plus',
      unit_limit: 10,
      start_date: addMonths(today(), -2),
      end_date: addMonths(today(), -1),
      grace_days: 7,
      amount: 15000,
      paid_on: today(),
      reason: 'First manually received subscription fee',
      reference: 'CASH-001',
      request_key: 'subscription-1',
      password,
    };
    await assert.rejects(
      subscriptions.update(session, landlord.profile.id, { ...body, password: 'bad' }, 'admin'),
      /password/,
    );
    await subscriptions.update(session, landlord.profile.id, body, 'admin');
    assert.equal(
      l.one('SELECT unit_limit FROM landlord_subscriptions WHERE owner_id=?', landlord.profile.id)
        .unit_limit,
      100,
      'canonical plan allowance ignores a client-supplied limit',
    );
    assert.equal(
      (await subscriptions.update(session, landlord.profile.id, body, 'admin')).replayed,
      true,
    );
    assert.equal(l.one('SELECT COUNT(*) n FROM subscription_events').n, 1);
    const result = subscriptions.list(session, {});
    assert.equal(result.items[0].subscription_status, 'expired');
    assert.equal(result.fees_received_this_month, 15000);
    assert.equal(accounts.isSuspended(landlord.profile.id), false);
    assert.ok(accounts.session(accounts.cookie(landlord.token)));
    assert.throws(
      () => subscriptions.list(accounts.session(accounts.cookie(landlord.token)), {}),
      /Verify/,
    );
    assert.equal(subscriptionState(null), 'unassigned');
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 0);
    assert.throws(() => l.run('DELETE FROM subscription_events'), /immutable/);
  } finally {
    l.db.close();
  }
});

test('deposit deletion is owner scoped, audited, replay safe and cannot leave a negative held balance', () => {
  const { l, b, csv } = fixture();
  try {
    const result = b.commitImport('a', { id: b.previewImport('a', { csv }).id, confirm: true });
    const tenancy = result.records[0].tenancy_id,
      entry = b.deposits('a')[0].events[0];
    const refund = b.recordDeposit('a', {
      tenancy_id: tenancy,
      kind: 'refund',
      amount: 40000,
      event_date: today(),
      notes: 'Returned cash',
      request_key: 'refund-delete-test',
    });
    assert.throws(
      () => b.deleteDeposit('b', entry.id, { reason: 'Wrong owner', confirm: true }),
      /not found/,
    );
    assert.throws(
      () => b.deleteDeposit('a', entry.id, { reason: 'Mistake', confirm: false }),
      /Confirm/,
    );
    assert.throws(
      () => b.deleteDeposit('a', entry.id, { reason: 'Mistake', confirm: true }),
      /already been used/,
    );
    b.deleteDeposit('a', refund.id, { reason: 'Duplicate refund entry', confirm: true });
    assert.equal(b.depositBalance('a', tenancy), 100000);
    assert.equal(
      b.deleteDeposit('a', refund.id, { reason: 'Retry', confirm: true }).replayed,
      true,
    );
    b.deleteDeposit('a', entry.id, { reason: 'Incorrect opening deposit', confirm: true });
    assert.equal(b.depositBalance('a', tenancy), 0);
    assert.equal(l.one('SELECT COUNT(*) n FROM deposit_events').n, 2);
    assert.ok(b.deposits('a')[0].events.every((e) => e.deleted_at));
    assert.equal(l.one("SELECT COUNT(*) n FROM audit_log WHERE action='deposit.deleted'").n, 2);
    assert.throws(() => l.run('DELETE FROM deposit_events WHERE id=?', entry.id), /immutable/);
  } finally {
    l.db.close();
  }
});

test('batch deletion archives only its tenants atomically, preserves deposits and history, and cannot be replayed as a new import', async () => {
  const { l, b, csv } = fixture();
  const { createApp } = await import('../backend/server.mjs');
  const { TenantLifecycle } = await import('../backend/tenant-lifecycle.mjs');
  const { TenantPortal } = await import('../backend/tenant-portal.mjs');
  const server = createApp(l),
    life = new TenantLifecycle(l, server.accounts, {}),
    portal = new TenantPortal(l, server.accounts, {}, false);
  try {
    const first = b.previewImport('a', { csv });
    const committed = b.commitImport('a', { id: first.id, confirm: true });
    const second = b.previewImport('a', {
      csv: csv.replace(',001,', ',002,').replace('Existing Tenant', 'Second Tenant'),
    });
    const other = b.commitImport('a', { id: second.id, confirm: true });
    assert.equal(b.imports('a').length, 2);
    assert.equal(b.imports('b').length, 0);
    assert.throws(
      () => b.deleteImport('b', first.id, { reason: 'Wrong owner', confirm: true }, life, portal),
      /not found/,
    );
    assert.throws(
      () =>
        b.deleteImport('a', first.id, { reason: 'Not confirmed', confirm: false }, life, portal),
      /Confirm/,
    );
    assert.throws(
      () =>
        b.deleteImport('a', first.id, { reason: 'Simulated failure', confirm: true }, life, {
          refreshSessions: () => {
            throw Error('failure');
          },
        }),
      /failure/,
    );
    assert.equal(life.state('a', committed.records[0].tenant_id), 'active');
    b.deleteImport('a', first.id, { reason: 'Duplicate batch', confirm: true }, life, portal);
    assert.equal(life.state('a', committed.records[0].tenant_id), 'archived');
    assert.equal(life.state('a', other.records[0].tenant_id), 'active');
    assert.equal(
      l.one(
        'SELECT portal_until FROM tenant_lifecycle WHERE tenant_id=?',
        committed.records[0].tenant_id,
      ).portal_until,
      addMonths(today(), 3),
    );
    assert.equal(b.depositBalance('a', committed.records[0].tenancy_id), 100000);
    assert.ok(b.imports('a').find((x) => x.id === first.id).deleted_at);
    assert.equal(
      b.deleteImport('a', first.id, { reason: 'Retry', confirm: true }, life, portal).replayed,
      true,
    );
    assert.throws(() => b.commitImport('a', { id: first.id, confirm: true }), /batch was deleted/);
    b.previewImport('a', { csv: csv.replace(addMonths(today(), -3), today()) }); // freed unit can take a new assignment without overlapping historical occupancy.
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, 2);
  } finally {
    l.db.close();
  }
});
