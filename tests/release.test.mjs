import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger, addMonths, today } from '../backend/ledger.mjs';
import { BusinessRecords } from '../backend/business.mjs';

function setup() {
  const l = new Ledger();
  const owner = 'release-owner';
  l.run(
    'INSERT INTO landlords VALUES (?,?,?,?,?,?)',
    owner,
    'release@example.test',
    'Owner',
    'test',
    'unused',
    new Date().toISOString(),
  );
  const property = l.create(owner, 'properties', {
    name: 'Release Court',
    address: 'Synthetic',
    district: 'Test',
  }).id;
  const unit = l.create(owner, 'units', { property_id: property, number: 'A1', rent: 300000 }).id;
  const tenant = l.create(owner, 'tenants', { name: 'Synthetic Tenant', phone: 'test' }).id;
  const tenancy = l.create(owner, 'tenancies', {
    tenant_id: tenant,
    unit_id: unit,
    start_date: today(),
    rent: 300000,
    frequency: 1,
  }).id;
  return { l, owner, property, unit, tenant, tenancy };
}
const pay = (s, amount, start = today(), end = addMonths(today(), 1), extra = {}) =>
  s.l.pay(s.owner, {
    tenancy_id: s.tenancy,
    tenant_id: s.tenant,
    amount,
    payment_date: today(),
    period_start: start,
    period_end: end,
    request_key: randomUUID(),
    ...extra,
  });
function atDate(day, fn) {
  const RealDate = globalThis.Date,
    fixed = new RealDate(`${day}T09:00:00Z`).valueOf();
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

test('future partial record shows selected-period balance, then top-up produces Nil', () => {
  const s = setup();
  const next = addMonths(today(), 1),
    end = addMonths(today(), 2);
  pay(s, 300000);
  const future = pay(s, 100000, next, end);
  assert.equal(future.remaining, 200000);
  assert.equal(future.balance_display, 'UGX 200,000');
  assert.equal(future.credit, 0);
  assert.equal(future.selected_due, 300000);
  assert.equal(s.l.portfolio(s.owner).summary.overdue, 0);
  const topup = pay(s, 200000, next, end);
  assert.equal(topup.balance_display, 'Nil');
  assert.equal(s.l.portfolio(s.owner).summary.balance, 0);
  s.l.db.close();
});
test('advance credit reduces next month on dashboard catch-up exactly once', () => {
  const s = setup();
  const next = addMonths(today(), 1);
  pay(s, 350000);
  assert.equal(s.l.portfolio(s.owner).summary.credit, 50000);
  atDate(next, () => {
    const summary = s.l.portfolio(s.owner).summary;
    assert.equal(summary.balance, 250000);
    assert.equal(summary.credit, 0);
    assert.equal(s.l.portfolio(s.owner).summary.balance, 250000);
    assert.equal(s.l.portfolio(s.owner).charges.length, 2);
  });
  s.l.db.close();
});
test('misaligned paid-for dates are rejected without financial writes', () => {
  const s = setup();
  const day = new Date(today());
  day.setUTCDate(day.getUTCDate() + 1);
  const shifted = day.toISOString().slice(0, 10);
  assert.throws(() => pay(s, 300000, shifted, addMonths(shifted, 1)), /rent schedule/);
  assert.equal(s.l.portfolio(s.owner).payments.length, 0);
  s.l.db.close();
});
test('move-out frees unit and preserves old contacts/receipts; conflicting reassignments denied', () => {
  const s = setup();
  const next = addMonths(today(), 1);
  const receipt = pay(s, 300000);
  const snapshot = s.l.one('SELECT snapshot FROM receipts WHERE id=?', receipt.id).snapshot;
  s.l.endTenancy(s.owner, s.tenancy, next);
  const replacement = s.l.create(s.owner, 'tenants', { name: 'Next Tenant', phone: 'test' }).id;
  const nextRental = s.l.create(s.owner, 'tenancies', {
    tenant_id: replacement,
    unit_id: s.unit,
    start_date: next,
    rent: 300000,
    frequency: 1,
  });
  assert.ok(nextRental.id);
  assert.throws(
    () =>
      s.l.create(s.owner, 'tenancies', {
        tenant_id: replacement,
        unit_id: s.unit,
        start_date: today(),
        rent: 300000,
        frequency: 1,
      }),
    /overlapping/,
  );
  s.l.edit(s.owner, 'tenants', s.tenant, { name: 'Edited contact' });
  assert.equal(s.l.one('SELECT snapshot FROM receipts WHERE id=?', receipt.id).snapshot, snapshot);
  assert.equal(s.l.receipt(s.owner, receipt.id).tenant_name, 'Synthetic Tenant');
  s.l.db.close();
});
test('rent changes affect only unbilled effective periods', () => {
  const s = setup();
  const next = addMonths(today(), 1);
  pay(s, 300000);
  s.l.changeRent(s.owner, s.tenancy, { effective_date: next, rent: 350000 });
  const preview = s.l.preview(s.owner, {
    tenancy_id: s.tenancy,
    amount: 100000,
    payment_date: today(),
    period_start: next,
    period_end: addMonths(today(), 2),
  });
  assert.equal(preview.selected_due, 350000);
  assert.equal(preview.remaining, 250000);
  assert.equal(s.l.portfolio(s.owner).charges[0].amount, 300000);
  atDate(next, () => assert.equal(s.l.portfolio(s.owner).charges.at(-1).amount, 350000));
  s.l.db.close();
});
test('audited correction retains original, creates replacement, reconciles and replays safely', () => {
  const s = setup();
  const original = pay(s, 100000);
  const key = randomUUID();
  const body = {
    amount: 150000,
    payment_date: today(),
    period_start: today(),
    period_end: addMonths(today(), 1),
    notes: 'Corrected entry',
    reason: 'Typed the amount incorrectly',
    request_key: key,
  };
  const replacement = s.l.correct(s.owner, original.payment_id, body);
  assert.equal(s.l.portfolio(s.owner).summary.cash, 150000);
  assert.equal(s.l.portfolio(s.owner).summary.balance, 150000);
  assert.equal(s.l.portfolio(s.owner).payments.length, 2);
  assert.equal(s.l.receipt(s.owner, original.id).amount, 100000);
  assert.equal(s.l.receipt(s.owner, original.id).correction.replacement_receipt_id, replacement.id);
  assert.equal(s.l.correct(s.owner, original.payment_id, body).id, replacement.id);
  assert.throws(
    () => s.l.correct(s.owner, original.payment_id, { ...body, reason: 'Different' }),
    /already been corrected/,
  );
  assert.throws(
    () => s.l.correct(s.owner, replacement.payment_id, { ...body, request_key: key }),
    /new correction request key/,
  );
  s.l.db.close();
});
test('correction failure rolls back original exclusion and all replacement effects', () => {
  const s = setup();
  const original = pay(s, 100000);
  assert.throws(() =>
    s.l.correct(s.owner, original.payment_id, {
      amount: 200000,
      payment_date: today(),
      period_start: today(),
      period_end: today(),
      request_key: randomUUID(),
      reason: 'Mistake',
    }),
  );
  assert.equal(s.l.portfolio(s.owner).summary.cash, 100000);
  assert.equal(s.l.receipt(s.owner, original.id).correction, null);
  s.l.db.close();
});
test('reports use actual receipt dates, preserve corrected originals and isolate filters', () => {
  const s = setup();
  const original = pay(s, 100000);
  s.l.correct(s.owner, original.payment_id, {
    amount: 150000,
    payment_date: today(),
    period_start: today(),
    period_end: addMonths(today(), 1),
    request_key: randomUUID(),
    reason: 'Mistake',
  });
  const report = s.l.report(s.owner, {
    from: today(),
    to: today(),
    property_id: s.property,
    tenant_id: s.tenant,
  });
  assert.equal(report.summary.cash, 150000);
  assert.deepEqual(report.collection, { records: 1, units: 1 });
  assert.equal(report.payments.length, 2);
  assert.equal(report.by_day[0].amount, 150000);
  assert.equal(report.by_property[0].amount, 150000);
  assert.throws(() => s.l.report(s.owner, { property_id: 'foreign' }), /not found/);
  s.l.db.close();
});
test('monthly cash collection preserves receipts after vacancy, excludes deposits and counts advances only when received', () => {
  const s = atDate('2026-01-01', setup);
  try {
    atDate('2026-01-01', () => {
      s.l.create(s.owner, 'units', { property_id: s.property, number: 'A2', rent: 300000 });
      pay(s, 300000);
      new BusinessRecords(s.l).recordDeposit(s.owner, {
        tenancy_id: s.tenancy,
        kind: 'received',
        amount: 100000,
        event_date: today(),
        notes: 'Security deposit held separately from rent',
        request_key: 'monthly-deposit',
      });
      s.l.endTenancy(s.owner, s.tenancy, '2026-01-15');
    });
    atDate('2026-02-02', () => {
      const tenant = s.l.create(s.owner, 'tenants', { name: 'Next tenant', phone: 'test' }).id;
      const tenancy = s.l.create(s.owner, 'tenancies', {
        tenant_id: tenant,
        unit_id: s.unit,
        start_date: '2026-02-01',
        rent: 300000,
        frequency: 1,
      }).id;
      s.l.pay(s.owner, {
        tenancy_id: tenancy,
        amount: 900000,
        payment_date: today(),
        period_start: '2026-02-01',
        period_end: '2026-05-01',
        request_key: 'three-month-advance',
      });
    });
    atDate('2026-03-15', () => {
      const jan = s.l.report(s.owner, { from: '2026-01-01', to: '2026-01-31' });
      const feb = s.l.report(s.owner, {
        from: '2026-02-01',
        to: '2026-02-28',
        property_id: s.property,
      });
      const march = s.l.report(s.owner, { from: '2026-03-01', to: '2026-03-31' });
      assert.equal(jan.summary.cash, 300000);
      assert.deepEqual(jan.collection, { records: 1, units: 1 });
      assert.equal(feb.summary.cash, 900000);
      assert.deepEqual(feb.collection, { records: 1, units: 1 });
      assert.equal(march.summary.cash, 0);
      assert.deepEqual(march.collection, { records: 0, units: 0 });
      assert.deepEqual(feb.by_month, [{ period: '2026-02', amount: 900000 }]);
      assert.equal(jan.payments[0].snapshot.tenant_name, 'Synthetic Tenant');
    });
  } finally {
    s.l.db.close();
  }
});

test('reminder events are persistent, idempotent and in-app only', () => {
  const s = setup();
  const next = addMonths(today(), 1);
  pay(s, 1, today(), addMonths(today(), 2));
  const day = new Date(next);
  day.setUTCDate(day.getUTCDate() - 3);
  atDate(day.toISOString().slice(0, 10), () => {
    s.l.billing(s.owner);
    const count = s.l.one('SELECT COUNT(*) n FROM notifications WHERE owner_id=?', s.owner).n;
    assert.ok(count >= 2);
    s.l.billing(s.owner);
    assert.equal(
      s.l.one('SELECT COUNT(*) n FROM notifications WHERE owner_id=?', s.owner).n,
      count,
    );
  });
  s.l.db.close();
});
