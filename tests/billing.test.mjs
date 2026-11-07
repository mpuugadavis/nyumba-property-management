import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { Billing, BILLING_TERMS, smsCycle } from '../backend/billing.mjs';
import { planAccess, getPlans } from '../backend/plan-policy.mjs';
import { createApp } from '../backend/server.mjs';
import { TenantPortal } from '../backend/tenant-portal.mjs';
import { TenantLifecycle } from '../backend/tenant-lifecycle.mjs';
import { smsOperations } from '../backend/sms-operations.mjs';
const provider = {
  name: 'fixture-payments',
  methods: ['Synthetic fixture'],
  async createCheckout(c) {
    return { reference: 'pay-' + c.id };
  },
  async verifyNotification(raw, headers) {
    if (headers['x-test-signature'] !== 'fixture-valid') return null;
    return JSON.parse(raw);
  },
};
function owner(db, id = 'a') {
  db.run(
    'INSERT OR IGNORE INTO landlords VALUES(?,?,?,?,?,?)',
    id,
    id + '@example.test',
    id,
    '0700000000',
    'unused',
    new Date().toISOString(),
  );
  return id;
}
function plan(db, id, name) {
  db.run(
    'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET plan=excluded.plan,start_date=excluded.start_date,end_date=excluded.end_date,grace_days=0',
    id,
    name,
    name === 'Nyumba Plus' ? 100 : 0,
    today(),
    addMonths(today(), 1),
    0,
    new Date().toISOString(),
  );
}
const request = (kind = 'lifetime', name = 'Nyumba Lifetime', cycle = null) => ({
  kind,
  package: name,
  cycle,
  request_key: randomUUID(),
  accept_terms: true,
  terms_version: BILLING_TERMS,
});
function event(c, status = 'paid', id = c.id + ':' + status) {
  return {
    checkout_id: c.id,
    event_id: id,
    transaction_id: 'tx-' + c.id,
    status,
    amount: c.amount,
    currency: c.currency,
  };
}
const verified = (b, c, status = 'paid', id) =>
  b.confirm(event(c, status, id), provider.name, 'live');
function fixture(options = {}) {
  const db = new Ledger();
  owner(db);
  owner(db, 'b');
  return { db, b: new Billing(db, { paymentProvider: provider, ...options }) };
}

test('central prices, paid portal/offline/ads and active-unit quotas preserve archived history', async () => {
  const { db, b } = fixture();
  try {
    assert.deepEqual(
      getPlans(db).map((p) => [p.monthly_sms, p.monthly_price, p.annual_price]),
      [
        [0, 0, 0],
        [15, 15000, 150000],
        [30, 35000, 350000],
        [30, undefined, undefined],
      ],
    );
    const p = db.create('a', 'properties', {
      name: 'Court',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    db.addNumberedUnits('a', p, { unit_from: '001', unit_to: '005', rent: 60000 });
    assert.throws(
      () => db.create('a', 'units', { property_id: p, number: '006', rent: 60000 }),
      /Nyumba Free/,
    );
    const u = db.one('SELECT id FROM units LIMIT 1').id;
    db.edit('a', 'units', u, { archived: true });
    assert.equal(planAccess(db, 'a').units_used, 4);
    db.create('a', 'units', { property_id: p, number: '006', rent: 60000 });
    assert.throws(() => db.edit('a', 'units', u, { archived: false }), /Nyumba Free/);
    assert.equal(db.owned('units', u, 'a').archived, 1);
    const portal = new TenantPortal(db, {}, {}, false);
    assert.throws(() => portal.checkAccess('missing', 'a'), /plan does not include/);
    plan(db, 'a', 'Nyumba Plus');
    assert.equal(planAccess(db, 'a').tenant_portal, true);
    assert.equal(planAccess(db, 'a').offline_enabled, true);
    b.configure({
      advertisement: { title: 'Local sponsor', text: 'Public message', url: 'https://example.com' },
    });
    assert.equal(planAccess(db, 'a').advertisement, null);
    assert.equal(planAccess(db, 'b').ads_active, true);
    const c = await b.checkout('a', request());
    verified(b, c);
    const access = planAccess(db, 'a');
    assert.equal(access.name, 'Nyumba Lifetime');
    assert.equal(access.unit_limit, null);
    assert.equal(access.monthly_sms, 30);
    assert.equal(access.offline_until, null);
    assert.equal(access.founding_customer, true);
    db.addNumberedUnits('a', p, { unit_from: 'L001', unit_to: 'L101', rent: 60000 });
    assert.equal(
      planAccess(db, 'a').units_used,
      106,
      'Lifetime can create more than 100 active units',
    );
    await assert.rejects(b.checkout('a', request()), /already purchased Lifetime/);
    verified(b, c, 'refunded');
    assert.notEqual(planAccess(db, 'a').name, 'Nyumba Lifetime');
    verified(b, c, 'paid', 'late-repeat');
    assert.notEqual(planAccess(db, 'a').name, 'Nyumba Lifetime');
    assert.equal(db.one('SELECT COUNT(*) n FROM units').n, 107);
    const empty = db.create('a', 'properties', {
      name: 'Empty property',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    db.edit('a', 'properties', empty, { archived: true });
    db.edit('a', 'properties', empty, { archived: false });
    assert.equal(
      planAccess(db, 'a').units_used,
      106,
      'restoring an empty property does not add units',
    );
  } finally {
    db.db.close();
  }
});

test('sandbox never grants real entitlements; terms, owner references and failed states are enforced', async () => {
  const { db, b } = fixture({ paymentProvider: null, testActions: true });
  try {
    await assert.rejects(b.checkout('a', { ...request(), accept_terms: false }), /Accept/);
    const req = request(),
      c = await b.checkout('a', req);
    assert.equal(c.mode, 'test');
    assert.equal((await b.checkout('a', req)).id, c.id);
    await assert.rejects(b.checkout('a', request()), /existing checkout/);
    assert.throws(() => b.testResult('b', c.id, 'paid'), /not found/);
    b.testResult('a', c.id, 'failed');
    assert.equal(planAccess(db, 'a').name, 'Nyumba Free');
    b.testResult('a', c.id, 'paid');
    assert.equal(planAccess(db, 'a').name, 'Nyumba Free');
    assert.equal(b.allocation('live').issued, 0);
    assert.equal(b.allocation('test').issued, 1);
    assert.match(b.purchaseReceipt('a', db.one('SELECT id FROM billing_receipts').id).mode, /test/);
    assert.throws(() => b.testResult('a', c.id, 'unknown'), /Invalid/);
  } finally {
    db.db.close();
  }
});

test('simultaneous checkouts across database connections reserve only 100, including late confirmations', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nyumba-billing-')),
    path = join(dir, 'ledger.db'),
    db = new Ledger(path),
    other = new Ledger(path);
  const a = new Billing(db, { paymentProvider: provider }),
    b = new Billing(other, { paymentProvider: provider });
  try {
    for (let i = 0; i < 102; i++) owner(db, 'o' + i);
    const results = await Promise.allSettled(
      Array.from({ length: 101 }, (_, i) => (i % 2 ? a : b).checkout('o' + i, request())),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 100);
    assert.equal(a.allocation().remaining, 0);
    const held = results[0].value;
    db.run('UPDATE billing_checkouts SET expires_at=? WHERE id=?', Date.now() - 1, held.id);
    const replacement = await b.checkout('o101', request());
    const late = verified(a, held);
    assert.equal(late.review_required, true);
    assert.equal(a.allocation().issued, 0);
    verified(a, replacement);
    for (const r of results.slice(1)) {
      if (r.status === 'fulfilled') verified(a, r.value);
    }
    assert.equal(a.allocation().issued, 100);
    assert.equal(a.allocation().remaining, 0);
    await assert.rejects(b.checkout('o0', request()), /closed/);
    assert.equal(db.one('SELECT COUNT(*) n FROM lifetime_licenses').n, 100);
    // Refunds retain the original founding allocation rather than recycling a 101st license.
    verified(a, replacement, 'refunded');
    assert.equal(a.allocation().issued, 100);
  } finally {
    db.db.close();
    other.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verified callbacks validate amount/currency/reference; retries are exactly once and revocations retain receipt', async () => {
  const { db, b } = fixture();
  try {
    const c = await b.checkout('a', request());
    assert.throws(() => b.confirm({ ...event(c), amount: 1 }, provider.name, 'live'), /amount/);
    assert.throws(
      () => b.confirm({ ...event(c), currency: 'USD' }, provider.name, 'live'),
      /currency/,
    );
    assert.throws(
      () => b.confirm({ ...event(c), checkout_id: 'wrong' }, provider.name, 'live'),
      /not found/,
    );
    verified(b, c, 'failed');
    assert.equal(db.one('SELECT COUNT(*) n FROM lifetime_licenses').n, 0);
    const result = verified(b, c);
    verified(b, c);
    verified(b, c, 'paid', 'new-event-same-payment');
    assert.equal(db.one('SELECT COUNT(*) n FROM billing_transactions').n, 1);
    assert.equal(db.one('SELECT COUNT(*) n FROM billing_receipts').n, 1);
    assert.equal(db.one('SELECT COUNT(*) n FROM lifetime_licenses').n, 1);
    assert.throws(() => b.purchaseReceipt('b', result.receipt_id), /not found/);
    const d = await b.checkout('b', request());
    assert.throws(
      () => b.confirm({ ...event(d), transaction_id: 'tx-' + c.id }, provider.name, 'live'),
      /already used/,
    );
    verified(b, c, 'disputed');
    assert.equal(planAccess(db, 'a').name, 'Nyumba Free');
    assert.equal(b.purchaseReceipt('a', result.receipt_id).current_status, 'disputed');
    assert.throws(() => db.run('DELETE FROM billing_receipts'), /immutable/);
  } finally {
    db.db.close();
  }
});

test('subscription periods renew from end, pricing snapshots persist and admin-only billing configuration is validated', async () => {
  const { db, b } = fixture();
  try {
    const c = await b.checkout('a', request('subscription', 'Nyumba Plus', 'annual'));
    assert.equal(c.amount, 150000);
    verified(b, c);
    assert.equal(planAccess(db, 'a').subscription_end, addMonths(today(), 12));
    const d = await b.checkout('a', request('subscription', 'Nyumba Plus', 'monthly'));
    b.configure({ plus_monthly: 17000 });
    assert.equal(d.amount, 15000);
    verified(b, d);
    assert.equal(planAccess(db, 'a').subscription_end, addMonths(today(), 13));
    assert.throws(() => b.configure({ founding_limit: 101 }), /fixed/);
    assert.throws(() => b.configure({ plus_monthly: 0 }), /Invalid/);
    assert.equal(getPlans(db)[1].monthly_price, 17000);
    verified(b, d, 'refunded');
    assert.equal(
      planAccess(db, 'a').subscription_end,
      addMonths(today(), 12),
      'refunding a renewal preserves the preceding paid year',
    );
    verified(b, c, 'refunded');
    assert.equal(planAccess(db, 'a').name, 'Nyumba Free');
    assert.equal(db.one('SELECT COUNT(*) n FROM billing_transactions').n, 2);
  } finally {
    db.db.close();
  }
});

function dueTenant(db, id = 'a') {
  const property = db.create(id, 'properties', {
    name: 'Court',
    address: 'Lane',
    district: 'Kampala',
  }).id;
  const unit = db.create(id, 'units', { property_id: property, number: '001', rent: 60000 }).id;
  return db.create(id, 'tenants', {
    name: 'Tenant',
    phone: '0700000001',
    unit_id: unit,
    start_date: today(),
  }).id;
}
test('known pre-network sample failures release reservations once without touching later or ordinary unknown sends', async () => {
  const { db, b } = fixture({
    smsProvider: {
      async send() {
        return { status: 'unknown' };
      },
    },
  });
  try {
    plan(db, 'a', 'Nyumba Plus');
    const tenant = db.create('a', 'tenants', { name: 'Sample Tenant', phone: '0700000001' }).id;
    const old = await b.sendReminder('a', {
      tenant_id: tenant,
      sample: true,
      request_key: randomUUID(),
    });
    // Reproduce the two distinct legacy form keys recorded before sample deduplication.
    const later = { id: randomUUID() };
    db.run(
      'INSERT INTO sms_usage SELECT ?,owner_id,?,payload_hash,cycle,included,purchased,recipient,body,status,provider_id,created_at,updated_at FROM sms_usage WHERE id=?',
      later.id,
      randomUUID(),
      old.id,
    );
    db.run(
      'INSERT INTO sms_segments SELECT ?,included,purchased FROM sms_segments WHERE usage_id=?',
      later.id,
      old.id,
    );
    const ordinary = await b.sendReminder('a', {
      tenant_id: dueTenant(db),
      request_key: randomUUID(),
    });
    db.run('UPDATE sms_usage SET created_at=? WHERE id=?', '2026-11-07T01:00:00.000Z', old.id);
    db.run('UPDATE sms_usage SET created_at=? WHERE id=?', '2026-11-07T03:00:00.000Z', later.id);
    db.run('UPDATE sms_usage SET created_at=? WHERE id=?', '2026-11-07T01:00:00.000Z', ordinary.id);
    const options = { blockedSampleCutoff: '2026-11-07T02:00:00.000Z' };
    new Billing(db, options);
    new Billing(db, options);
    assert.equal(db.one('SELECT status FROM sms_usage WHERE id=?', old.id).status, 'failed');
    assert.equal(db.one('SELECT status FROM sms_usage WHERE id=?', later.id).status, 'unknown');
    assert.equal(db.one('SELECT status FROM sms_usage WHERE id=?', ordinary.id).status, 'unknown');
    assert.equal(
      db.one("SELECT COUNT(*) n FROM audit_log WHERE action='sms.sample_not_submitted'").n,
      1,
    );
  } finally {
    db.db.close();
  }
});
test('sample SMS uses the saved tenant identity and credits without inventing rent due', async () => {
  const delivered = [];
  const { db, b } = fixture({
    smsProvider: {
      async send(message) {
        delivered.push(message);
        return { status: 'sent', id: 'sample-accepted' };
      },
    },
  });
  try {
    plan(db, 'a', 'Nyumba Plus');
    const tenant = db.create('a', 'tenants', { name: 'Sample Tenant', phone: '0700000001' }).id;
    const key = randomUUID();
    await assert.rejects(
      b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() }),
      /no posted rent due/,
    );
    await b.sendReminder('a', { tenant_id: tenant, request_key: key, sample: true });
    await b.sendReminder('a', { tenant_id: tenant, request_key: key, sample: true });
    await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID(), sample: true });
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].to, '+256700000001');
    assert.equal(
      delivered[0].text,
      'Hello Sample Tenant, this is a sample SMS from Nyumba to confirm our messaging service. No payment is requested.',
    );
    assert.equal(b.smsBalance('a').included_used, 1);
    await assert.rejects(
      b.sendReminder('b', { tenant_id: tenant, request_key: randomUUID(), sample: true }),
    );
    await assert.rejects(
      b.sendReminder('a', { tenant_id: tenant, request_key: key }),
      /another reminder/,
    );
  } finally {
    db.db.close();
  }
});

test('admin SMS demand covers allowances, purchased commitments and buffer without transferring money', async () => {
  let checks = 0;
  const { db, b } = fixture({
    smsProvider: {
      async send() {
        return { status: 'sent', id: 'accepted' };
      },
      async balance() {
        checks++;
        return { status: 'ok', balance: 3500 };
      },
    },
  });
  try {
    createApp(db, null, { env: {} }); // Initialize the existing administration schema.
    plan(db, 'a', 'Nyumba Plus');
    plan(db, 'b', 'Nyumba Pro');
    const tenant = dueTenant(db);
    const purchase = await b.checkout('a', request('sms', 'starter'));
    verified(b, purchase);
    await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() });
    const access = { isAdmin: () => false, isSuspended: () => false };
    const report = await smsOperations(db, b, access, 35);
    assert.equal(report.monthly_allowance, 45);
    assert.equal(report.monthly_remaining, 44);
    assert.equal(report.purchased_remaining, 20);
    assert.equal(report.accepted_last30, 1);
    assert.equal(report.capacity_target, 78);
    assert.equal(report.estimated_wallet_budget, 2730);
    assert.equal(report.wallet.balance, 3500);
    assert.equal(report.automatic_supplier_funding, false);
    assert.equal(report.verified_topup_revenue, 1000);
    assert.equal(report.estimated_sales_margin, 300);
    assert.equal(report.packages.find((p) => p.id === 'bulk').estimated_margin, 1500);
    await smsOperations(db, b, access, 35);
    assert.equal(checks, 1);
    const limited = await smsOperations(
      db,
      b,
      { isAdmin: () => false, isSuspended: (id) => id === 'b' },
      35,
    );
    assert.equal(limited.monthly_allowance, 15);
    assert.equal(JSON.stringify(report).includes('example.test'), false);
    await assert.rejects(smsOperations(db, b, access, NaN), /estimated SMS cost/);
  } finally {
    db.db.close();
  }
});
test('SMS packages, subscription-cycle allowances, multipart reservations and verified purchases remain owner scoped', async () => {
  let sends = 0;
  const { db, b } = fixture({
    smsProvider: {
      async send() {
        sends++;
        return { status: 'sent', id: 'segment-' + sends };
      },
    },
  });
  try {
    assert.deepEqual(
      b.overview('a').sms_packages.map((p) => [p.name, p.credits, p.price]),
      [
        ['Starter', 20, 1000],
        ['Basic', 50, 2500],
        ['Standard', 100, 4500],
        ['Business', 250, 10000],
        ['Bulk', 500, 19000],
      ],
    );
    assert.equal(b.smsBalance('a').monthly_allowance, 0);
    plan(db, 'a', 'Nyumba Pro');
    assert.equal(b.smsBalance('a').monthly_allowance, 30);
    plan(db, 'a', 'Nyumba Plus');
    assert.equal(b.smsBalance('a').monthly_allowance, 15);
    const tenant = dueTenant(db);
    const purchase = await b.checkout('a', request('sms', 'starter'));
    assert.equal(b.smsBalance('a').purchased_balance, 0);
    verified(b, purchase);
    verified(b, purchase);
    assert.equal(b.smsBalance('a').purchased_balance, 20);
    assert.equal(b.smsBalance('b').purchased_balance, 0);
    await assert.rejects(b.sendReminder('b', { tenant_id: tenant, request_key: randomUUID() }));
    for (let i = 0; i < 14; i++)
      await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() });
    db.run('UPDATE tenants SET name=? WHERE id=?', 'A'.repeat(110), tenant);
    const key = randomUUID();
    await Promise.all([
      b.sendReminder('a', { tenant_id: tenant, request_key: key }),
      b.sendReminder('a', { tenant_id: tenant, request_key: key }),
    ]);
    const balance = b.smsBalance('a');
    assert.equal(sends, 15);
    assert.equal(balance.included_used, 15);
    assert.equal(balance.monthly_used, 16);
    assert.equal(balance.included_remaining, 0);
    assert.equal(balance.purchased_balance, 19);
    assert.equal(balance.total_available, 19);
    assert.ok(balance.history.some((u) => u.included === 1 && u.purchased === 1));
    b.smsProvider = {
      async send() {
        return { status: 'unknown' };
      },
    };
    const uncertain = randomUUID();
    await b.sendReminder('a', { tenant_id: tenant, request_key: uncertain });
    await b.sendReminder('a', { tenant_id: tenant, request_key: uncertain });
    assert.equal(b.smsBalance('a').reserved, 2);
    assert.equal(b.smsBalance('a').purchased_balance, 17);
    assert.equal(b.smsBalance('a').included_used, 15);
    b.smsProvider = {
      async send() {
        return { status: 'failed' };
      },
    };
    await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() });
    assert.equal(b.smsBalance('a').purchased_balance, 17);
    db.run(
      'UPDATE landlord_subscriptions SET end_date=? WHERE owner_id=?',
      addMonths(today(), 12),
      'a',
    );
    const renewed = b.smsBalance('a', addMonths(today(), 1));
    assert.equal(renewed.included_remaining, 15);
    assert.equal(renewed.purchased_balance, 17);
    assert.equal(renewed.cycle, addMonths(today(), 1));
    b.smsBalance('a', addMonths(today(), 1));
    assert.equal(
      db.one(
        'SELECT COUNT(*) n FROM sms_allowances WHERE owner_id=? AND cycle=?',
        'a',
        renewed.cycle,
      ).n,
      1,
    );
    assert.deepEqual(smsCycle('2026-01-31', '2026-02-28'), {
      start: '2026-02-28',
      end: '2026-03-31',
    });
    assert.deepEqual(smsCycle('2026-01-31', '2026-03-01'), {
      start: '2026-02-28',
      end: '2026-03-31',
    });
    const lifetime = await b.checkout('b', request());
    verified(b, lifetime);
    assert.equal(b.smsBalance('b').monthly_allowance, 30);
    const unavailable = new Billing(db);
    await assert.rejects(unavailable.checkout('a', request('sms', 'starter')), /unavailable/);
  } finally {
    db.db.close();
  }
});
test('SMS ledger spends included first, keeps purchased separate, resets monthly, releases definite failures and deduplicates concurrent sends', async () => {
  let sends = 0;
  const { db, b } = fixture({
    smsProvider: {
      async send() {
        sends++;
        await new Promise((r) => setTimeout(r, 2));
        return { status: 'sent', id: 'sms-' + sends };
      },
    },
  });
  try {
    plan(db, 'a', 'Nyumba Plus');
    const tenant = dueTenant(db);
    assert.equal(b.smsBalance('a').included_remaining, 15);
    assert.equal(b.smsBalance('b').monthly_allowance, 0);
    await assert.rejects(b.checkout('a', request('sms', 'missing')), /not available/);
    b.configure({
      sms_packages: [{ id: 'small', name: 'SMS pack', price: 100, credits: 5, active: true }],
    });
    const c = await b.checkout('a', request('sms', 'small'));
    b.configure({ sms_packages: [] });
    verified(b, c);
    assert.equal(b.smsBalance('a').purchased_balance, 5);
    const key = randomUUID();
    await Promise.all([
      b.sendReminder('a', { tenant_id: tenant, request_key: key }),
      b.sendReminder('a', { tenant_id: tenant, request_key: key }),
    ]);
    assert.equal(sends, 1);
    assert.equal(b.smsBalance('a').included_remaining, 14);
    for (let i = 0; i < 15; i++)
      await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() });
    assert.equal(b.smsBalance('a').included_remaining, 0);
    assert.equal(b.smsBalance('a').purchased_balance, 4);
    b.smsProvider = {
      async send() {
        return { status: 'failed' };
      },
    };
    await b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() });
    assert.equal(b.smsBalance('a').purchased_balance, 4);
    b.smsProvider = {
      async send() {
        throw Error('network');
      },
    };
    const uncertain = randomUUID();
    await b.sendReminder('a', { tenant_id: tenant, request_key: uncertain });
    await b.sendReminder('a', { tenant_id: tenant, request_key: uncertain });
    assert.equal(b.smsBalance('a').purchased_balance, 3);
    db.run(
      "UPDATE sms_usage SET cycle='2000-01',created_at='2000-01-01T00:00:00.000Z' WHERE included=1",
    );
    assert.equal(b.smsBalance('a').included_remaining, 15);
    assert.equal(b.smsBalance('a').purchased_balance, 3);
    verified(b, c, 'refunded');
    assert.equal(b.smsBalance('a').purchased_balance, 0);
    assert.equal(b.smsBalance('a').purchased_debt, 2);
    await assert.rejects(
      b.sendReminder('a', { tenant_id: tenant, request_key: randomUUID() }),
      /refunded/,
    );
    const unavailable = new Billing(db);
    await assert.rejects(
      unavailable.sendReminder('a', { tenant_id: tenant, request_key: 'missing-provider' }),
      /not configured/,
    );
  } finally {
    db.db.close();
  }
});

test('HTTP checkout access, verified provider notifications, test-production boundary and private purchase PDFs', async () => {
  const db = new Ledger(),
    server = createApp(db, null, { billingProvider: provider });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const reg = await server.accounts.register(
      {
        name: 'Owner',
        email: 'billing@example.test',
        phone: '0700000000',
        password: 'A secure fixture password',
      },
      'billing',
    );
    const cookie = server.accounts.cookie(reg.token),
      base = 'http://127.0.0.1:' + server.address().port;
    const call = (path, body, headers = {}) =>
      fetch(base + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    assert.equal((await fetch(base + '/api/billing')).status, 401);
    const c = await (await call('billing/checkouts', request())).json();
    assert.equal(c.amount, 300000);
    assert.equal(
      (await call('billing/checkouts/' + c.id + '/test-result', { status: 'paid' })).status,
      403,
    );
    assert.equal((await call('webhooks/billing', event(c))).status, 401);
    assert.equal(planAccess(db, reg.profile.id).name, 'Nyumba Free');
    const confirmation = await call('webhooks/billing', event(c), {
      'x-test-signature': 'fixture-valid',
      Origin: 'https://provider.example',
    });
    assert.equal(confirmation.status, 200);
    const result = await confirmation.json();
    assert.equal(planAccess(db, reg.profile.id).name, 'Nyumba Lifetime');
    const receipt = await call('billing/receipts/' + result.receipt_id + '/pdf');
    assert.equal(receipt.status, 200);
    assert.equal(receipt.headers.get('content-type'), 'application/pdf');
    const androidReceipt = await call('receipts/purchase-' + result.receipt_id + '/pdf');
    assert.equal(androidReceipt.status, 200);
    assert.equal(androidReceipt.headers.get('content-type'), 'application/pdf');
    const another = await server.accounts.register(
      {
        name: 'Other',
        email: 'other-billing@example.test',
        phone: '0700000001',
        password: 'A separate fixture password',
      },
      'other',
    );
    assert.equal(
      (
        await call('receipts/purchase-' + result.receipt_id + '/pdf', undefined, {
          Cookie: server.accounts.cookie(another.token),
        })
      ).status,
      404,
    );
    assert.match(
      Buffer.from(await receipt.arrayBuffer())
        .subarray(0, 8)
        .toString(),
      /^%PDF/,
    );
    assert.equal(
      (
        await call('admin/billing/config', {
          settings: { founding_price: 1 },
          password: 'A secure fixture password',
        })
      ).status,
      403,
    );
    assert.equal(
      (await call('billing/sms/reminders', { tenant_id: 'x', request_key: 'x' })).status,
      503,
    );
  } finally {
    await new Promise((r) => server.close(r));
    db.db.close();
  }
  const prodDb = new Ledger(),
    prod = createApp(prodDb, null, { production: true, env: {}, requireEmailVerification: false });
  assert.equal(prod.billing.testActions, false);
  assert.equal(prod.billing.paymentProvider, null);
  prodDb.db.close();
});

test('portal downgrade blocks access without deleting tenant accounts, history or sessions; paid restoration resumes them', async () => {
  const { db, b } = fixture();
  try {
    new TenantLifecycle(db, {}, {});
    const id = dueTenant(db),
      portal = new TenantPortal(db, {}, {}, false);
    plan(db, 'a', 'Nyumba Pro');
    assert.equal(planAccess(db, 'a').monthly_sms, 30);
    portal.checkAccess(id, 'a');
    const rental = db.one('SELECT id FROM tenancies WHERE tenant_id=?', id).id;
    const receipt = db.pay('a', {
      tenancy_id: rental,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: randomUUID(),
    });
    db.run(
      'INSERT INTO tenant_accounts VALUES(?,?,?,?,?,?)',
      id,
      'a',
      'T-FIXTURE',
      'encoded',
      new Date().toISOString(),
      receipt.id,
    );
    db.run('INSERT INTO tenant_sessions VALUES(?,?,?)', 'fixture-token-hash', id, 0);
    db.run('DELETE FROM landlord_subscriptions WHERE owner_id=?', 'a');
    assert.throws(() => portal.history({ tenant_id: id, owner_id: 'a' }), /plan does not include/);
    assert.throws(
      () => portal.receipt({ tenant_id: id, owner_id: 'a' }, receipt.id),
      /plan does not include/,
    );
    assert.equal(db.one('SELECT COUNT(*) n FROM tenant_sessions').n, 1);
    assert.equal(db.one('SELECT COUNT(*) n FROM receipts').n, 1);
    const c = await b.checkout('a', request());
    verified(b, c);
    portal.checkAccess(id, 'a');
    assert.equal(portal.history({ tenant_id: id, owner_id: 'a' }).total, 1);
    assert.equal(db.one('SELECT COUNT(*) n FROM tenant_accounts').n, 1);
  } finally {
    db.db.close();
  }
});

test('expired reservations release capacity, paid test credits never become real and Free may buy optional SMS packs', async () => {
  const { db, b } = fixture();
  try {
    const c = await b.checkout('a', request());
    db.run('UPDATE billing_checkouts SET expires_at=? WHERE id=?', Date.now() - 1, c.id);
    assert.equal(b.allocation().remaining, 100);
    const d = await b.checkout('a', request());
    assert.equal(b.allocation().reserved, 1);
    verified(b, c);
    assert.equal(b.allocation().issued, 1);
    b.cancel('a', d.id);
    assert.equal(b.allocation().reserved, 0);
    b.configure({
      sms_packages: [
        { id: 'future-pack', name: 'Fixture only', credits: 2, price: 100, active: true },
      ],
    });
    const pack = await b.checkout('b', request('sms', 'future-pack'));
    verified(b, pack);
    assert.equal(b.smsBalance('b').monthly_allowance, 0);
    assert.equal(b.smsBalance('b').purchased_balance, 2);
    const sandbox = new Billing(db, { testActions: true });
    const sample = await sandbox.checkout('b', request('sms', 'future-pack'));
    sandbox.testResult('b', sample.id, 'paid');
    assert.equal(b.smsBalance('b').purchased_balance, 2);
  } finally {
    db.db.close();
  }
});

test('refunding a current period cannot unlock a future paid renewal early', async () => {
  const { db, b } = fixture();
  try {
    const first = await b.checkout('a', request('subscription', 'Nyumba Plus', 'monthly'));
    verified(b, first);
    const second = await b.checkout('a', request('subscription', 'Nyumba Plus', 'monthly'));
    verified(b, second);
    verified(b, first, 'refunded');
    assert.equal(planAccess(db, 'a').name, 'Nyumba Free');
    assert.equal(planAccess(db, 'a', addMonths(today(), 1)).name, 'Nyumba Plus');
  } finally {
    db.db.close();
  }
});

test('additive billing migration and unit archive column can be reopened without losing rental data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nyumba-billing-migration-')),
    path = join(dir, 'ledger.db');
  let db = new Ledger(path);
  try {
    owner(db);
    const property = db.create('a', 'properties', {
      name: 'Existing property',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    const unit = db.create('a', 'units', { property_id: property, number: '001', rent: 60000 }).id;
    db.db.exec(
      'ALTER TABLE units DROP COLUMN archived; ALTER TABLE billing_checkouts DROP COLUMN details;',
    );
    db.db.close();
    db = new Ledger(path);
    assert.equal(db.owned('units', unit, 'a').archived, 0);
    assert.equal(db.owned('properties', property, 'a').name, 'Existing property');
    assert.equal(db.one('SELECT COUNT(*) n FROM schema_migrations WHERE version=3').n, 1);
    db.db.close();
    db = new Ledger(path);
    assert.equal(planAccess(db, 'a').units_used, 1);
  } finally {
    db.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
