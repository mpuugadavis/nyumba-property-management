imp
test('rent-context suggests the final scheduled period ending on move-out date', () => {
  const db = new Ledger();
  const owner = 'rent-context-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)",
    owner, 'rent-context@example.test', 'Owner', '+256700000042', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', { name: 'Context Court', address: 'Kampala', district: 'Kampala' }).id;
  const unit = db.create(owner, 'units', { property_id: property, number: 'RC001', rent: 60000 }).id;
  const tenant = db.create(owner, 'tenants', { name: 'Context Tenant', phone: '+256700000043' }).id;
  const start = addMonths(today(), -1);
  const tenancy = db.create(owner, 'tenancies', {
    tenant_id: tenant, unit_id: unit, start_date: start, billing_start: start,
    end_date: today(), rent: 60000, frequency: 1,
  }).id;
  const suggestion = db.suggestRentPeriod(owner, tenancy);
  assert.equal(suggestion.previous_period_end, null);
  assert.equal(suggestion.suggested_period_start, start);
  assert.equal(suggestion.suggested_period_end, today());
  db.db.close();
});
ort test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger, addMonths, today, inWords } from '../backend/ledger.mjs';

function setup(start = today(), rent = 300000, frequency = 1) {
  const l = new Ledger();
  for (const id of ['owner-a', 'owner-b'])
    l.run(
      'INSERT INTO landlords VALUES (?,?,?,?,?,?)',
      id,
      `${id}@example.test`,
      id,
      '+256700000000',
      'unused',
      new Date().toISOString(),
    );
  const owner = 'owner-a';
  const property = l.create(owner, 'properties', {
    name: 'Test Court',
    district: 'Wakiso',
    address: 'Test Lane',
  }).id;
  const unit = l.create(owner, 'units', { property_id: property, number: 'A1', rent }).id;
  const tenant = l.create(owner, 'tenants', { name: 'Test Tenant', phone: '+256700000001' }).id;
  const tenancy = l.create(owner, 'tenancies', {
    tenant_id: tenant,
    unit_id: unit,
    start_date: start,
    rent,
    frequency,
  }).id;
  return { l, owner, property, unit, tenant, tenancy };
}
const pay = (s, amount, extra = {}) =>
  s.l.pay(s.owner, {
    tenancy_id: s.tenancy,
    amount,
    payment_date: today(),
    request_key: randomUUID(),
    ...extra,
  });

test('commercial rates persist separately and supply commercial numbered units in mixed properties', () => {
  const s = setup();
  const p = s.l.create(s.owner, 'properties', {
    name: 'Mixed business court',
    address: 'Lane',
    district: 'Wakiso',
    type: 'Mixed use',
    single_rent: 60000,
    commercial_rent: 200000,
  }).id;
  s.l.addNumberedUnits(s.owner, p, {
    unit_count: 2,
    unit_from: 'C001',
    unit_to: 'C002',
    unit_type: 'commercial',
  });
  let units = s.l.all('SELECT * FROM units WHERE property_id=?', p);
  assert.equal(units.length, 2);
  assert.ok(units.every((u) => u.rent === 200000 && u.unit_type === 'commercial'));
  s.l.edit(s.owner, 'properties', p, { commercial_rent: 250000 });
  assert.equal(s.l.owned('properties', p, s.owner).single_rent, 60000);
  s.l.addNumberedUnits(s.owner, p, {
    unit_count: 1,
    unit_from: 'C003',
    unit_to: 'C003',
    unit_type: 'commercial',
  });
  assert.equal(
    s.l.one('SELECT rent FROM units WHERE property_id=? AND number=?', p, 'C003').rent,
    250000,
  );
  assert.equal(s.l.owned('units', units[0].id, s.owner).rent, 200000);
  assert.throws(() => s.l.edit('owner-b', 'properties', p, { commercial_rent: 1 }));
  const commercial = s.l.create(s.owner, 'properties', {
    name: 'Shops',
    address: 'Lane',
    district: 'Wakiso',
    type: 'Commercial',
    commercial_rent: 350000,
    unit_count: 1,
    unit_from: '01',
    unit_to: '01',
  }).id;
  assert.equal(
    s.l.one('SELECT unit_type FROM units WHERE property_id=?', commercial).unit_type,
    'commercial',
  );
  s.l.db.close();
});

test('bulk numbered units and mixed room rates are atomic and owner scoped', () => {
  const s = setup();
  const property = s.l.create(s.owner, 'properties', {
    name: 'Mixed Court',
    address: 'Lane',
    district: 'Wakiso',
    unit_count: 3,
    unit_start: 1,
    unit_padding: 3,
    single_rent: 60000,
    double_rent: 100000,
  }).id;
  const units = s.l.all('SELECT * FROM units WHERE property_id=? ORDER BY number', property);
  assert.deepEqual(
    units.map((u) => u.number),
    ['001', '002', '003'],
  );
  assert.equal(units[0].rent, 60000);
  s.l.edit(s.owner, 'units', units[1].id, { unit_type: 'double', rent: 100000 });
  assert.equal(s.l.owned('units', units[1].id, s.owner).unit_type, 'double');
  const before = s.l.one('SELECT COUNT(*) n FROM properties').n;
  assert.throws(() =>
    s.l.create(s.owner, 'properties', {
      name: 'Bad',
      address: 'Lane',
      district: 'Wakiso',
      unit_count: 1001,
      single_rent: 60000,
    }),
  );
  assert.equal(s.l.one('SELECT COUNT(*) n FROM properties').n, before);
});

test('automatic monthly receipt rounds upward, continues prior coverage and replays without another number', () => {
  const s = setup('2026-01-01', 60000);
  const key = randomUUID();
  const first = pay(s, 150000, { auto_period: true, payment_date: '2026-01-15', request_key: key });
  assert.equal(first.number, 'A001');
  assert.equal(first.months_covered, 3);
  assert.equal(first.period_start, '2026-01-15');
  assert.equal(first.period_end, '2026-04-15');
  assert.equal(first.remaining, 30000);
  assert.equal(first.credit, 0);
  assert.equal(
    pay(s, 150000, { auto_period: true, payment_date: '2026-01-15', request_key: key }).id,
    first.id,
  );
  const second = pay(s, 60000, { auto_period: true, payment_date: '2026-02-15' });
  assert.equal(second.number, 'A002');
  assert.equal(second.period_start, '2026-04-15');
  assert.equal(second.period_end, '2026-05-15');
  assert.equal(second.remaining, 0);
  assert.equal(second.balance_display, 'Nil');
  assert.ok(second.portfolio_remaining >= 30000);
  assert.equal(s.l.receipt(s.owner, first.id).remaining, 30000);
});

test('calendar anchors preserve month-end and leap-year intent', () => {
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2024-01-31', 2), '2024-03-31');
  assert.equal(addMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(addMonths('2026-01-31', 3), '2026-04-30');
});

test('first automatic receipt reanchors compatible dates without losing charges and preserves month end', () => {
  const s = setup('2026-01-01', 60000);
  const r = pay(s, 60000, { auto_period: true, payment_date: '2026-02-01' });
  assert.equal(r.period_end, '2026-03-01');
  const charge = s.l.openCharges(s.owner, s.tenancy).find((c) => c.period_start === '2026-02-01');
  assert.equal(charge.balance, 0);
  const e = setup('2026-01-01', 60000);
  const first = pay(e, 60000, { auto_period: true, payment_date: '2026-01-31' });
  const second = pay(e, 60000, { auto_period: true, payment_date: '2026-02-01' });
  assert.equal(first.period_end, '2026-02-28');
  assert.equal(second.period_start, '2026-02-28');
  assert.equal(second.period_end, '2026-03-31');
});
test('partial payment, repeated key, altered payload, full settlement and advance reconcile', () => {
  const s = setup();
  const key = randomUUID();
  const receipt = pay(s, 100000, { request_key: key });
  assert.equal(receipt.remaining, 200000);
  assert.equal(receipt.credit, 0);
  assert.deepEqual(pay(s, 100000, { request_key: key }), receipt);
  assert.throws(() => pay(s, 100001, { request_key: key }), /different payment/);
  const advance = pay(s, 250000);
  assert.equal(advance.remaining, 0);
  assert.equal(advance.credit, 50000);
  const p = s.l.portfolio(s.owner);
  assert.equal(p.payments.length, 2);
  assert.equal(p.summary.cash, 350000);
  assert.equal(p.summary.credit, 50000);
  assert.equal(p.summary.billed, p.summary.cash - p.summary.credit + p.summary.balance);
  s.l.db.close();
});
test('reversal preserves receipt snapshot, reopens balance and does not issue on replay', () => {
  const s = setup();
  const key = randomUUID();
  const receipt = pay(s, 300000, { request_key: key });
  const stored = s.l.one('SELECT snapshot FROM receipts WHERE id=?', receipt.id).snapshot;
  s.l.reverse(s.owner, receipt.payment_id, 'Cash entry mistake');
  s.l.reverse(s.owner, receipt.payment_id, 'Cash entry mistake');
  assert.equal(s.l.portfolio(s.owner).summary.cash, 0);
  assert.equal(s.l.portfolio(s.owner).summary.balance, 300000);
  assert.equal(s.l.one('SELECT snapshot FROM receipts WHERE id=?', receipt.id).snapshot, stored);
  assert.ok(pay(s, 300000, { request_key: key }).reversal);
  assert.equal(s.l.portfolio(s.owner).payments.length, 1);
  assert.throws(() => s.l.run('DELETE FROM payments WHERE id=?', receipt.payment_id), /immutable/);
  assert.throws(
    () => s.l.run('UPDATE receipts SET snapshot=? WHERE id=?', '{}', receipt.id),
    /immutable/,
  );
  s.l.db.close();
});
test('cross-owner tenancy, payment, receipt and reversal access denied', () => {
  const s = setup();
  const r = pay(s, 1);
  assert.throws(
    () => s.l.create('owner-b', 'units', { property_id: s.property, number: 'B1', rent: 1 }),
    /not found/,
  );
  assert.throws(
    () => s.l.preview('owner-b', { tenancy_id: s.tenancy, amount: 1, payment_date: today() }),
    /not found/,
  );
  assert.throws(() => s.l.receipt('owner-b', r.id), /not found/);
  assert.throws(() => s.l.reverse('owner-b', r.payment_id, 'bad'), /not found/);
  assert.equal(s.l.portfolio('owner-b').payments.length, 0);
  assert.equal(s.l.portfolio('owner-b').tenants.length, 0);
  s.l.db.close();
});
test('case-insensitive unit uniqueness and tenancy overlap are enforced', () => {
  const s = setup();
  assert.throws(
    () => s.l.create(s.owner, 'units', { property_id: s.property, number: 'a1', rent: 1 }),
    /UNIQUE/,
  );
  assert.throws(
    () =>
      s.l.create(s.owner, 'tenancies', {
        unit_id: s.unit,
        tenant_id: s.tenant,
        start_date: today(),
        rent: 1,
        frequency: 1,
      }),
    /overlapping/,
  );
  s.l.db.close();
});
test('quarterly billing is idempotent and uses rent per period', () => {
  const start = addMonths(today(), -6);
  const s = setup(start, 900000, 3);
  const before = s.l.portfolio(s.owner);
  assert.ok(before.charges.length >= 2);
  assert.ok(before.charges.every((c) => c.amount === 900000));
  s.l.billing(s.owner);
  s.l.billing(s.owner);
  assert.equal(s.l.portfolio(s.owner).charges.length, before.charges.length);
  assert.equal(s.l.portfolio(s.owner).summary.expected_monthly, 300000);
  s.l.db.close();
});
test('invalid UGX/date rejected without partial financial writes', () => {
  const s = setup();
  for (const amount of [-1, 0, 1.5, NaN, Number.MAX_SAFE_INTEGER])
    assert.throws(() => pay(s, amount));
  assert.throws(() => pay(s, 1, { payment_date: '2026-02-30' }), /valid date/);
  assert.throws(() => pay(s, 1, { payment_date: '2099-01-01' }), /between move-in/);
  assert.equal(s.l.portfolio(s.owner).payments.length, 0);
  assert.equal(s.l.one('SELECT COUNT(*) n FROM receipts').n, 0);
  s.l.db.close();
});
test('receipt snapshot excludes identity documents and survives tenant/property edits', () => {
  const s = setup();
  const r = pay(s, 350000);
  s.l.run('UPDATE tenants SET name=? WHERE id=?', 'Changed name', s.tenant);
  s.l.run('UPDATE properties SET name=? WHERE id=?', 'Changed property', s.property);
  const reread = s.l.receipt(s.owner, r.id);
  assert.equal(reread.tenant_name, 'Test Tenant');
  assert.equal(reread.property, 'Test Court');
  assert.equal(reread.amount_words, 'Three hundred fifty thousand Ugandan shillings only');
  assert.equal('nin' in reread, false);
  assert.equal(inWords(1000000000000), 'One trillion');
  s.l.db.close();
});
test('explicit charge ordering changes allocation without crossing tenancy boundaries', () => {
  const s = setup(addMonths(today(), -2));
  const charges = s.l.openCharges(s.owner, s.tenancy);
  const selected = charges.at(-1);
  const r = pay(s, 100, { charge_ids: [selected.id] });
  assert.equal(r.allocations[0].charge_id, selected.id);
  assert.throws(() => pay(s, 1, { charge_ids: ['foreign-charge'] }), /not outstanding/);
  s.l.db.close();
});
test('transaction rolls back payment, allocation, receipt and audit on receipt write failure', () => {
  const s = setup();
  s.l.db.exec(
    "CREATE TRIGGER fail_receipt BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'test receipt failure'); END;",
  );
  assert.throws(() => pay(s, 300000), /test receipt failure/);
  assert.equal(s.l.one('SELECT COUNT(*) n FROM payments').n, 0);
  assert.equal(s.l.one('SELECT COUNT(*) n FROM allocations').n, 0);
  assert.equal(s.l.one("SELECT COUNT(*) n FROM audit_log WHERE action='payment.record'").n, 0);
  s.l.db.close();
});

test('manual received-rent record stores entered period and records Nil when settled', () => {
  const s = setup();
  const end = addMonths(today(), 1);
  const r = pay(s, 300000, { period_start: today(), period_end: end });
  assert.equal(r.period_start, today());
  assert.equal(r.period_end, end);
  assert.equal(r.balance_display, 'Nil');
  assert.equal(r.remaining, 0);
  assert.equal(s.l.portfolio(s.owner).payments.length, 1);
  s.l.db.close();
});

test('manual period validation prevents misleading dates and preserves request identity', () => {
  const s = setup();
  assert.throws(
    () => pay(s, 100, { period_start: today(), period_end: today() }),
    /period must end/,
  );
  assert.throws(() => pay(s, 100, { period_start: today() }), /valid date/);
  const key = randomUUID();
  const r = pay(s, 100, {
    request_key: key,
    period_start: today(),
    period_end: addMonths(today(), 1),
  });
  assert.equal(r.balance_display, 'UGX 299,900');
  assert.throws(
    () =>
      pay(s, 100, { request_key: key, period_start: today(), period_end: addMonths(today(), 2) }),
    /different payment/,
  );
  s.l.db.close();
});

test('next rent period starts at the previous recorded end, including future coverage', () => {
  const s = setup();
  assert.deepEqual(s.l.suggestRentPeriod(s.owner, s.tenancy), {
    previous_period_end: null,
    suggested_period_start: today(),
    suggested_period_end: addMonths(today(), 1),
  });
  const end = addMonths(today(), 2);
  pay(s, 300000, { period_start: today(), period_end: end });
  const suggestion = s.l.suggestRentPeriod(s.owner, s.tenancy);
  assert.equal(suggestion.previous_period_end, end);
  assert.equal(suggestion.suggested_period_start, end);
  assert.equal(suggestion.suggested_period_end, addMonths(today(), 3));
  // A later-entered receipt covering an older period must not rewind dates.
  pay(s, 100, { period_start: today(), period_end: addMonths(today(), 1) });
  assert.equal(s.l.suggestRentPeriod(s.owner, s.tenancy).suggested_period_start, end);
  assert.throws(() => s.l.suggestRentPeriod('owner-b', s.tenancy), /not found/);
  s.l.db.close();
});

test('period continuation handles legacy receipts, month-end and quarterly frequency', () => {
  const s = setup('2026-01-31', 300000, 1);
  pay(s, 300000, { period_start: '2026-01-31', period_end: '2026-02-28' });
  assert.equal(s.l.suggestRentPeriod(s.owner, s.tenancy).suggested_period_end, '2026-03-31');
  // A second rental record for the same tenant has independent history.
  const unit = s.l.create(s.owner, 'units', {
    property_id: s.property,
    number: 'B1',
    rent: 900000,
  }).id;
  const second = s.l.create(s.owner, 'tenancies', {
    tenant_id: s.tenant,
    unit_id: unit,
    start_date: '2026-01-31',
    rent: 900000,
    frequency: 3,
  }).id;
  assert.equal(s.l.suggestRentPeriod(s.owner, second).suggested_period_start, '2026-01-31');
  assert.equal(s.l.suggestRentPeriod(s.owner, second).suggested_period_end, '2026-04-30');
  const legacy = s.l.pay(s.owner, {
    tenancy_id: second,
    amount: 900000,
    payment_date: today(),
    request_key: randomUUID(),
  });
  assert.equal(
    s.l.suggestRentPeriod(s.owner, second).suggested_period_start,
    legacy.allocations.at(-1).period_end,
  );
  s.l.db.close();
});


test('final monthly rent ending today does not start a new month after move-out', () => {
  const db = new Ledger();
  const owner = 'final-rent-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)",
    owner, 'final-rent@example.test', 'Owner', '+256700000040', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', { name: 'Final Court', address: 'Kampala', district: 'Kampala' }).id;
  const unit = db.create(owner, 'units', { property_id: property, number: 'F001', rent: 60000 }).id;
  const tenant = db.create(owner, 'tenants', { name: 'Final Tenant', phone: '+256700000041' }).id;
  const start = addMonths(today(), -1);
  const tenancy = db.create(owner, 'tenancies', {
    tenant_id: tenant, unit_id: unit, start_date: start, billing_start: start,
    end_date: today(), rent: 60000, frequency: 1,
  }).id;
  const result = db.automaticPeriod(owner, {
    tenancy_id: tenancy, payment_date: today(), amount: 60000,
  });
  assert.equal(result.period_start, start);
  assert.equal(result.period_end, today());
  db.db.close();
});
