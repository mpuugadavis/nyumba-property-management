import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { planAccess } from '../backend/plan-policy.mjs';
import { createApp } from '../backend/server.mjs';
function fixture() {
  const l = new Ledger();
  for (const owner of ['a', 'b'])
    l.run(
      'INSERT INTO landlords VALUES(?,?,?,?,?,?)',
      owner,
      owner + '@example.test',
      owner,
      '000',
      'unused',
      new Date().toISOString(),
    );
  const property = l.create('a', 'properties', {
    name: 'Court',
    address: 'Lane',
    district: 'Wakiso',
  }).id;
  const plan = (name, start = today(), end = addMonths(today(), 1), grace = 0) =>
    l.run(
      'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET plan=excluded.plan,unit_limit=excluded.unit_limit,start_date=excluded.start_date,end_date=excluded.end_date,grace_days=excluded.grace_days',
      'a',
      name,
      name === 'Nyumba Pro' ? 0 : name === 'Nyumba Plus' ? 100 : 5,
      start,
      end,
      grace,
      new Date().toISOString(),
    );
  return { l, property, plan };
}
test('Free unit limit is enforced for individual, numbered and property creation with atomic rollback', () => {
  const { l, property } = fixture();
  try {
    assert.equal(planAccess(l, 'a').name, 'Nyumba Free');
    l.addNumberedUnits('a', property, { unit_from: 'S001', unit_to: 'S004', rent: 60000 });
    assert.throws(
      () => l.addNumberedUnits('a', property, { unit_from: 'S005', unit_to: 'S006', rent: 60000 }),
      /Nyumba Free/,
    );
    assert.equal(planAccess(l, 'a').units_used, 4);
    assert.throws(
      () =>
        l.create('a', 'properties', {
          name: 'Too many',
          address: 'Lane',
          district: 'Wakiso',
          single_rent: 60000,
          unit_count: 2,
          unit_from: '001',
          unit_to: '002',
        }),
      /Nyumba Free/,
    );
    assert.equal(l.one('SELECT COUNT(*) n FROM properties WHERE owner_id=?', 'a').n, 1);
    l.create('a', 'units', { property_id: property, number: 'S005', rent: 60000 });
    assert.throws(
      () => l.create('a', 'units', { property_id: property, number: 'S006', rent: 60000 }),
      /Nyumba Free/,
    );
    l.edit('a', 'properties', property, { archived: true });
    assert.equal(planAccess(l, 'a').units_used, 0, 'archived units release active capacity');
    l.edit('a', 'properties', property, { archived: false });
    assert.equal(planAccess(l, 'a').units_used, 5);
    assert.equal(planAccess(l, 'b').units_used, 0);
    assert.equal(planAccess(l, 'a').ads_eligible, true);
    assert.equal(planAccess(l, 'a').ads_active, false);
  } finally {
    l.db.close();
  }
});

test('HTTP unit limits cannot be bypassed by batch creation or claiming a paid plan', async () => {
  const l = new Ledger(),
    server = createApp(l);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const user = await server.accounts.register(
      {
        name: 'Owner',
        email: 'plans@example.test',
        phone: '000',
        password: 'Plan testing password 2026',
      },
      'plans',
    );
    const base = 'http://127.0.0.1:' + server.address().port + '/api/';
    const request = (path, body) =>
      fetch(base + path, {
        method: 'POST',
        headers: { Cookie: server.accounts.cookie(user.token), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const property = l.create(user.profile.id, 'properties', {
      name: 'Court',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    const tooMany = await request(`properties/${property}/units/batch`, {
      unit_from: '001',
      unit_to: '006',
      rent: 60000,
      plan: 'Nyumba Pro',
    });
    assert.equal(tooMany.status, 403);
    assert.equal(l.one('SELECT COUNT(*) n FROM units').n, 0);
    assert.equal(
      (
        await request(`properties/${property}/units/batch`, {
          unit_from: '001',
          unit_to: '005',
          rent: 60000,
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await request('units', {
          property_id: property,
          number: '006',
          rent: 60000,
          unit_limit: 10000,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request('admin/subscriptions/' + user.profile.id, {
          plan: 'Nyumba Pro',
          password: 'Plan testing password 2026',
        })
      ).status,
      403,
    );
  } finally {
    await new Promise((r) => server.close(r));
    l.db.close();
  }
});
test('Plus supports 100 units; Pro has no plan cap; expiry preserves receipts and existing units', () => {
  const { l, property, plan } = fixture();
  try {
    plan('Nyumba Plus');
    l.addNumberedUnits('a', property, { unit_from: 'S001', unit_to: 'S100', rent: 60000 });
    assert.equal(planAccess(l, 'a').ad_free, true);
    assert.throws(
      () => l.create('a', 'units', { property_id: property, number: 'S101', rent: 60000 }),
      /Nyumba Pro/,
    );
    plan('Nyumba Pro');
    l.create('a', 'units', { property_id: property, number: 'S101', rent: 60000 });
    assert.equal(planAccess(l, 'a').unit_limit, null);
    const unit = l.one('SELECT id FROM units WHERE property_id=?', property).id;
    const tenant = l.create('a', 'tenants', {
      name: 'Tenant',
      phone: '000',
      unit_id: unit,
      start_date: today(),
    });
    plan('Nyumba Plus', addMonths(today(), -2), today(), 0);
    assert.equal(planAccess(l, 'a').name, 'Nyumba Free');
    assert.equal(planAccess(l, 'a').over_limit, true);
    const receipt = l.pay('a', {
      tenancy_id: tenant.tenancy_id,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'free-retains-receipts',
    });
    assert.equal(l.receipt('a', receipt.id).amount, 60000);
    assert.equal(l.portfolio('a').units.length, 101);
    plan('Nyumba Plus', addMonths(today(), -2), today(), 7);
    assert.equal(planAccess(l, 'a').name, 'Nyumba Plus');
    assert.equal(planAccess(l, 'a').in_grace, true);
    plan('Nyumba Pro', addMonths(today(), 1), addMonths(today(), 2));
    assert.equal(planAccess(l, 'a').name, 'Nyumba Free', 'future plans cannot activate early');
    l.run('UPDATE properties SET deleted_at=? WHERE id=?', today(), property);
    assert.equal(planAccess(l, 'a').units_used, 0, 'deleted properties release capacity');
  } finally {
    l.db.close();
  }
});
