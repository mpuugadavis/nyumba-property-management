import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger, unitNumbers, today, addMonths } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
import { createApp } from '../backend/server.mjs';
const password = 'A strong property test password';
async function fixture() {
  const ledger = new Ledger(),
    accounts = new Accounts(ledger);
  const user = await accounts.register(
    { name: 'Owner', email: 'owner@example.test', phone: '+256700000000', password },
    'test',
  );
  const owner = user.profile.id;
  ledger.run(
    'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
    owner,
    'Nyumba Plus',
    100,
    today(),
    addMonths(today(), 1),
    0,
    new Date().toISOString(),
  );
  const property = ledger.create(owner, 'properties', {
    name: 'Test Court',
    address: 'Test',
    district: 'Wakiso',
    single_rent: 60000,
    unit_count: 10,
    unit_from: 'S001',
    unit_to: 'S010',
  }).id;
  return { ledger, accounts, owner, property };
}
test('numbered ranges preserve prefixes and zero padding and reject inconsistent counts', () => {
  assert.deepEqual(
    unitNumbers({ unit_count: 10, unit_from: 'S001', unit_to: 'S010' }),
    Array.from({ length: 10 }, (_, i) => 'S' + String(i + 1).padStart(3, '0')),
  );
  assert.deepEqual(unitNumbers({ unit_from: '001', unit_to: '003' }), ['001', '002', '003']);
  assert.deepEqual(
    unitNumbers({ unit_count: 2, unit_start: 9, unit_prefix: 'B', unit_padding: 3 }),
    ['B009', 'B010'],
  );
  for (const body of [
    { unit_count: 9, unit_from: 'S001', unit_to: 'S010' },
    { unit_from: 'S010', unit_to: 'S001' },
    { unit_from: 'S001', unit_to: 'T010' },
    { unit_from: 'S01', unit_to: 'S010' },
    { unit_from: 'S0000', unit_to: 'S1001' },
  ])
    assert.throws(() => unitNumbers(body));
});
test('numbered batches are atomic, owner scoped and reject duplicate references', async () => {
  const { ledger: l, owner, property } = await fixture();
  try {
    assert.equal(l.all('SELECT * FROM units WHERE property_id=?', property).length, 10);
    const saved = l.addNumberedUnits(owner, property, {
      unit_count: 10,
      unit_from: 'D001',
      unit_to: 'D010',
      unit_type: 'double',
      rent: 120000,
    });
    assert.equal(saved.count, 10);
    assert.equal(
      l.one('SELECT rent FROM units WHERE property_id=? AND number=?', property, 'D010').rent,
      120000,
    );
    assert.throws(
      () =>
        l.addNumberedUnits(owner, property, { unit_from: 's000', unit_to: 's003', rent: 60000 }),
      /already exists/,
    );
    assert.equal(l.one('SELECT COUNT(*) n FROM units WHERE property_id=?', property).n, 20);
    assert.throws(() =>
      l.addNumberedUnits('other-owner', property, {
        unit_from: 'X001',
        unit_to: 'X002',
        rent: 60000,
      }),
    );
  } finally {
    l.db.close();
  }
});
test('property deletion requires the owner password and preserves historical cash and receipts', async () => {
  const { ledger: l, accounts: a, owner, property } = await fixture();
  try {
    await assert.rejects(
      a.deleteProperty(owner, property, { password: 'wrong' }, 'test'),
      (e) => e.status === 403,
    );
    assert.equal(l.owned('properties', property, owner).deleted_at, null);
    const unit = l.one('SELECT id FROM units WHERE property_id=? LIMIT 1', property).id;
    const start = addMonths(today(), -1);
    const tenant = l.create(owner, 'tenants', {
      name: 'Tenant',
      phone: '+256700000001',
      unit_id: unit,
      start_date: start,
    });
    const receipt = l.pay(owner, {
      tenancy_id: tenant.tenancy_id,
      amount: 180000,
      payment_date: start,
      auto_period: true,
      request_key: randomUUID(),
    });
    const original = JSON.stringify(l.receipt(owner, receipt.id));
    await assert.rejects(a.deleteProperty(owner, property, { password }, 'test'), /Move out/);
    l.endTenancy(owner, tenant.tenancy_id, today());
    await a.deleteProperty(owner, property, { password }, 'test');
    assert.ok(l.owned('properties', property, owner).deleted_at);
    assert.equal(l.portfolio(owner).summary.vacant, 0);
    assert.equal(l.portfolio(owner).summary.cash, 180000);
    assert.equal(JSON.stringify(l.receipt(owner, receipt.id)), original);
    const report = l.report(owner, { property_id: property, from: start, to: today() });
    assert.equal(report.summary.cash, 180000);
    assert.equal(report.occupancy.total, 0);
    assert.throws(
      () => l.edit(owner, 'properties', property, { name: 'Restore', archived: false }),
      /deleted/,
    );
    assert.throws(() =>
      l.addNumberedUnits(owner, property, { unit_from: 'Z001', unit_to: 'Z002', rent: 60000 }),
    );
    const audit = l.one("SELECT details FROM audit_log WHERE action='property.delete'").details;
    assert.equal(audit.includes(password), false);
    assert.equal(audit.includes('wrong'), false);
  } finally {
    l.db.close();
  }
});
test('property DELETE and batch HTTP routes require authentication and owner reauthentication', async () => {
  const l = new Ledger(),
    server = createApp(l);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const call = (path, body, token, method = 'POST') =>
    fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    });
  try {
    const register = async (email) =>
      (
        await (
          await call('mobile/register', { name: 'Owner', email, phone: '+256700000000', password })
        ).json()
      ).token;
    const token = await register('a@example.test'),
      other = await register('b@example.test');
    const owner = l.one('SELECT id FROM landlords WHERE email=?', 'a@example.test').id;
    l.run(
      'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
      owner,
      'Nyumba Plus',
      100,
      today(),
      addMonths(today(), 1),
      0,
      new Date().toISOString(),
    );
    const property = await (
      await call('properties', { name: 'API Property', address: 'Test', district: 'Wakiso' }, token)
    ).json();
    assert.equal(
      (await call('properties/' + property.id, { password }, null, 'DELETE')).status,
      401,
    );
    assert.equal(
      (await call('properties/' + property.id, { password }, other, 'DELETE')).status,
      404,
    );
    assert.equal(
      (await call('properties/' + property.id, { password: 'wrong' }, token, 'DELETE')).status,
      403,
    );
    assert.equal(
      (
        await call(
          'properties/' + property.id + '/units/batch',
          { unit_count: 10, unit_from: 'S001', unit_to: 'S010', rent: 60000 },
          token,
        )
      ).status,
      201,
    );
    assert.equal(
      (await call('properties/' + property.id, { password }, token, 'DELETE')).status,
      200,
    );
    assert.equal(
      (
        await call(
          'properties/' + property.id + '/units/batch',
          { unit_from: 'X001', unit_to: 'X002', rent: 60000 },
          token,
        )
      ).status,
      400,
    );
  } finally {
    await new Promise((r) => server.close(r));
    l.db.close();
  }
});
test('password confirmation has persistent attempt limits', async () => {
  const { ledger: l, accounts: a, owner, property } = await fixture();
  try {
    for (let i = 0; i < 15; i++)
      await assert.rejects(
        a.deleteProperty(owner, property, { password: 'wrong' }, 'test'),
        (e) => e.status === 403,
      );
    await assert.rejects(
      new Accounts(l).deleteProperty(owner, property, { password }, 'test'),
      (e) => e.status === 429,
    );
    assert.equal(l.owned('properties', property, owner).deleted_at, null);
  } finally {
    l.db.close();
  }
});
