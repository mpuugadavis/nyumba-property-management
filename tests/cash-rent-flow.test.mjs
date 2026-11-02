import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { dateSuggestions } from '../backend/date-suggestions.mjs';
import { receiptPdf } from '../backend/pdf.mjs';
function fixture() {
  const l = new Ledger();
  for (const owner of ['a', 'b'])
    l.run(
      'INSERT INTO landlords VALUES (?,?,?,?,?,?)',
      owner,
      owner + '@example.test',
      owner,
      '+256700000000',
      'unused',
      new Date().toISOString(),
    );
  const property = l.create('a', 'properties', {
    name: 'Cash Court',
    address: 'Test',
    district: 'Wakiso',
  }).id;
  const room = (number, rent = 60000) =>
    l.create('a', 'units', { property_id: property, number, rent }).id;
  return { l, room };
}

test('automatic rent uses scheduled monthly increases and reductions, with accurate partial balances', async () => {
  for (const [nextRate, amount, months, balance] of [
    [120000, 180000, 2, 0],
    [120000, 150000, 2, 30000],
    [30000, 120000, 3, 0],
  ]) {
    const { l, room } = fixture();
    try {
      const saved = l.create('a', 'tenants', {
        name: 'Scheduled rate tenant',
        phone: '+256700000001',
        unit_id: room('001'),
        start_date: today(),
      });
      l.changeRent('a', saved.tenancy_id, {
        rent: nextRate,
        effective_date: addMonths(today(), 1),
      });
      const body = {
        tenancy_id: saved.tenancy_id,
        amount,
        payment_date: today(),
        auto_period: true,
        request_key: randomUUID(),
      };
      const preview = l.preview('a', body);
      assert.equal(preview.months_covered, months);
      assert.equal(preview.remaining, balance);
      const receipt = l.pay('a', body);
      assert.equal(receipt.period_end, addMonths(today(), months));
      assert.equal(receipt.remaining, balance);
      assert.equal(receipt.credit, 0);
      if (amount === 180000)
        for (const paper of ['A4', '58mm', '80mm']) {
          const pdf = await receiptPdf(
            {
              ...receipt,
              tenant_access: {
                account_ref: 'T-1234567890123456',
                code: 'NY-1234-5678-9012-3456-7890-1234',
                expires_at: '2026-11-09T00:00:00Z',
                url: 'https://nyumba-rent.mpuugadavis67.workers.dev',
              },
            },
            paper,
          );
          assert.equal(
            (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length,
            1,
            'Variable-rate receipt with first-login instructions fits ' + paper,
          );
        }
      assert.deepEqual(
        receipt.rate_schedule.map((r) => r.monthly_rate),
        [60000, nextRate],
      );
      const snapshot = JSON.stringify(receipt);
      assert.equal(l.pay('a', body).id, receipt.id);
      assert.equal(JSON.stringify(l.receipt('a', receipt.id)), snapshot);
    } finally {
      l.db.close();
    }
  }
});

test('automatic rent preserves month-end anchors through leap February and ignores supplied rate metadata', () => {
  const { l, room } = fixture();
  try {
    const saved = l.create('a', 'tenants', {
      name: 'Month-end tenant',
      phone: '+256700000001',
      unit_id: room('001'),
      start_date: '2024-01-31',
    });
    const make = (day) =>
      l.pay('a', {
        tenancy_id: saved.tenancy_id,
        amount: 60000,
        payment_date: day,
        auto_period: true,
        request_key: randomUUID(),
        rate_schedule: [{ monthly_rate: 1 }],
      });
    const first = make('2024-01-31');
    assert.equal(first.period_end, '2024-02-29');
    assert.deepEqual(
      dateSuggestions(l, 'a', '/api/payments/preview', { tenancy_id: saved.tenancy_id })[0],
      { payment_date: today(), period_start: '2024-02-29', period_end: '2024-03-31' },
    );
    const second = make('2024-02-10');
    assert.equal(
      dateSuggestions(l, 'a', '/api/payments/preview', { tenancy_id: saved.tenancy_id })[0]
        .period_start,
      '2024-03-31',
    );
    assert.equal(second.period_start, first.period_end);
    assert.equal(second.period_end, '2024-03-31');
    const third = make('2024-03-10');
    assert.equal(third.period_end, '2024-04-30');
    assert.ok(!first.rate_schedule);
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 3);
  } finally {
    l.db.close();
  }
});
test('cash record covers months and retains only the unpaid portion in the tenant count', () => {
  const { l, room } = fixture();
  try {
    const saved = l.create('a', 'tenants', {
      name: 'Cash Tenant',
      phone: '+256700000001',
      unit_id: room('001'),
      start_date: today(),
    });
    assert.ok(saved.tenancy_id);
    assert.equal(l.one('SELECT rent FROM tenancies WHERE id=?', saved.tenancy_id).rent, 60000);
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 0);
    const first = l.pay('a', {
      tenant_id: saved.id,
      tenancy_id: saved.tenancy_id,
      amount: 150000,
      payment_date: today(),
      auto_period: true,
      request_key: randomUUID(),
    });
    assert.equal(first.months_covered, 3);
    assert.equal(first.remaining, 30000);
    let d = l.portfolio('a');
    assert.equal(d.summary.cash, 150000);
    assert.equal(d.summary.outstanding_tenants, 1);
    assert.equal(d.tenants[0].outstanding_balance, 30000);
    const second = l.pay('a', {
      tenancy_id: saved.tenancy_id,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: randomUUID(),
    });
    assert.equal(second.period_start, first.period_end);
    const unpaid = l.openCharges('a', saved.tenancy_id).find((c) => c.balance > 0);
    l.pay('a', {
      tenancy_id: saved.tenancy_id,
      amount: unpaid.balance,
      payment_date: today(),
      period_start: unpaid.period_start,
      period_end: unpaid.period_end,
      request_key: randomUUID(),
    });
    d = l.portfolio('a');
    assert.equal(d.summary.outstanding_tenants, 0);
    assert.equal(d.tenants[0].outstanding_balance, 0);
  } finally {
    l.db.close();
  }
});

test('early rent extends the last recorded end date and issues a separate receipt without changing previous coverage', () => {
  const { l, room } = fixture();
  try {
    const tenant = l.create('a', 'tenants', {
      name: 'Advance Tenant',
      phone: '+256700000001',
      unit_id: room('001'),
      start_date: today(),
    });
    const record = (amount) => ({
      tenancy_id: tenant.tenancy_id,
      amount,
      payment_date: today(),
      auto_period: true,
      request_key: randomUUID(),
    });
    const first = l.pay('a', record(120000));
    const original = l.one('SELECT snapshot FROM receipts WHERE id=?', first.id).snapshot;
    assert.ok(first.period_end > today());
    const preview = l.preview('a', record(180000));
    assert.equal(preview.period_start, first.period_end);
    const next = l.pay('a', record(180000));
    assert.equal(next.payment_date, today());
    assert.equal(next.period_start, first.period_end);
    assert.equal(next.period_end, addMonths(first.period_end, 3));
    assert.notEqual(next.number, first.number);
    assert.equal(l.one('SELECT snapshot FROM receipts WHERE id=?', first.id).snapshot, original);
    assert.equal(l.suggestRentPeriod('a', tenant.tenancy_id).previous_period_end, next.period_end);
    assert.equal(l.one('SELECT COUNT(*) n FROM receipts WHERE owner_id=?', 'a').n, 2);
  } finally {
    l.db.close();
  }
});
test('tenant counts deduplicate multiple rooms and failed room registration rolls back the tenant', () => {
  const { l, room } = fixture();
  try {
    const unit = room('001');
    const first = l.create('a', 'tenants', {
      name: 'One Tenant',
      phone: '+256700000001',
      unit_id: unit,
      start_date: today(),
    });
    l.create('a', 'tenancies', {
      tenant_id: first.id,
      unit_id: room('002'),
      start_date: today(),
      rent: 60000,
      frequency: 1,
    });
    assert.equal(l.portfolio('a').summary.outstanding_tenants, 1);
    assert.equal(l.portfolio('a').tenants[0].outstanding_balance, 120000);
    const before = l.one('SELECT COUNT(*) n FROM tenants').n;
    assert.throws(() =>
      l.create('a', 'tenants', {
        name: 'Failed Occupancy',
        phone: '+256700000002',
        unit_id: unit,
        start_date: today(),
      }),
    );
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, before);
    assert.throws(() =>
      l.create('b', 'tenants', { name: 'Foreign Room', phone: '+256700000003', unit_id: unit }),
    );
    assert.equal(l.one('SELECT COUNT(*) n FROM tenants').n, before);
    assert.equal(l.portfolio('b').summary.outstanding_tenants, 0);
  } finally {
    l.db.close();
  }
});
test('new tenant API returns a room context that is scoped to its owner', async () => {
  const ledger = new Ledger();
  const server = createApp(ledger);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body, token) =>
    fetch(base + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    const reg = async (email) =>
      (
        await (
          await call('mobile/register', {
            name: 'Owner',
            email,
            phone: '+256700000000',
            password: 'A secure cash test passphrase',
          })
        ).json()
      ).token;
    const a = await reg('a@example.test'),
      b = await reg('b@example.test');
    const property = await (
      await call('properties', { name: 'API Court', address: 'Test', district: 'Wakiso' }, a)
    ).json();
    const unit = await (
      await call(
        'units',
        { property_id: property.id, number: 'D001', rent: 120000, unit_type: 'double' },
        a,
      )
    ).json();
    const response = await call(
      'tenants',
      { name: 'Double Room Tenant', phone: '+256700000001', unit_id: unit.id, start_date: today() },
      a,
    );
    assert.equal(response.status, 201);
    const saved = await response.json();
    const ctx = await call('tenancies/' + saved.tenancy_id + '/rent-context', undefined, a);
    assert.equal(ctx.status, 200);
    const rental = await ctx.json();
    assert.equal(rental.tenant_id, saved.id);
    assert.equal(rental.unit, 'D001');
    assert.equal(rental.rent, 120000);
    const beforePrint = ledger.one('SELECT COUNT(*) n FROM payments').n;
    assert.equal((await call('printing/test', undefined)).status, 401);
    for (const paper of ['A4', '58mm', '80mm']) {
      const print = await call('printing/test?paper=' + paper, undefined, a);
      assert.equal(print.status, 200);
      assert.equal(
        Buffer.from(await print.arrayBuffer())
          .subarray(0, 5)
          .toString(),
        '%PDF-',
      );
    }
    assert.equal(ledger.one('SELECT COUNT(*) n FROM payments').n, beforePrint);

    const receiptResponse = await call(
      'payments',
      {
        tenancy_id: rental.id,
        tenant_id: saved.id,
        amount: 240000,
        payment_date: today(),
        auto_period: true,
        request_key: randomUUID(),
      },
      a,
    );
    assert.equal(receiptResponse.status, 201);
    const receipt = await receiptResponse.json();
    assert.equal(receipt.months_covered, 2);
    assert.equal(receipt.period_end, addMonths(today(), 2));
    assert.equal(receipt.remaining, 0);
    const portfolio = await (await call('portfolio', undefined, a)).json();
    assert.equal(portfolio.summary.outstanding_tenants, 0);
    assert.equal(portfolio.summary.cash, 240000);
    const next = await (
      await call('tenancies/' + rental.id + '/rent-context', undefined, a)
    ).json();
    assert.equal(next.previous_period_end, receipt.period_end);
    assert.equal(
      (await call('tenancies/' + saved.tenancy_id + '/rent-context', undefined, b)).status,
      404,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    ledger.db.close();
  }
});
