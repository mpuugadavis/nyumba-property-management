import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
import { receiptPdf, printerTestPdf } from '../backend/pdf.mjs';
async function estate() {
  const l = new Ledger();
  const a = new Accounts(l);
  const result = await a.register(
    {
      name: 'Estate Owner',
      estate_name: 'Demo Gardens Estate',
      email: 'estate@example.test',
      phone: '+256700000000',
      password: 'A strong estate test passphrase',
    },
    'test',
  );
  return { l, a, owner: result.profile.id };
}
test('family houses have their own rate and estate names are preserved in receipt snapshots', async () => {
  const { l, a, owner } = await estate();
  try {
    const p = l.create(owner, 'properties', {
      name: 'Family Homes',
      type: 'Family house',
      address: 'Test Lane',
      district: 'Wakiso',
      unit_count: 1,
      unit_prefix: 'H',
      unit_padding: 3,
      house_rent: 400000,
    }).id;
    const u = l.one('SELECT * FROM units WHERE property_id=?', p);
    assert.equal(u.unit_type, 'house');
    assert.equal(u.rent, 400000);
    l.edit(owner, 'units', u.id, { unit_type: 'house' });
    const t = l.create(owner, 'tenants', {
      name: 'Family Tenant',
      phone: '+256700000001',
      unit_id: u.id,
      start_date: today(),
    });
    const receipt = l.pay(owner, {
      tenancy_id: t.tenancy_id,
      amount: 400000,
      payment_date: today(),
      auto_period: true,
      request_key: randomUUID(),
    });
    assert.equal(receipt.estate_name, 'Demo Gardens Estate');
    assert.equal(receipt.remaining, 0);
    a.updateProfile(owner, {
      name: 'Estate Owner',
      estate_name: 'Renamed Estate',
      phone: '+256700000000',
    });
    assert.equal(a.publicProfile(owner).estate_name, 'Renamed Estate');
    assert.equal(l.receipt(owner, receipt.id).estate_name, 'Demo Gardens Estate');
    for (const paper of ['A4', '58mm', '80mm']) {
      const pdf = await receiptPdf(receipt, paper);
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.ok(pdf.length > 1000);
    }
  } finally {
    l.db.close();
  }
});
test('early move-out frees a prepaid rental without reversing cash or rewriting its receipt', async () => {
  const { l, owner } = await estate();
  try {
    const p = l.create(owner, 'properties', {
      name: 'Test Court',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    const u = l.create(owner, 'units', { property_id: p, number: '001', rent: 60000 }).id;
    const start = addMonths(today(), -1);
    const t = l.create(owner, 'tenants', {
      name: 'Moving Tenant',
      phone: '+256700000001',
      unit_id: u,
      start_date: start,
    });
    const receipt = l.pay(owner, {
      tenancy_id: t.tenancy_id,
      amount: 180000,
      payment_date: start,
      auto_period: true,
      request_key: randomUUID(),
    });
    const original = JSON.stringify(l.receipt(owner, receipt.id));
    assert.ok(receipt.period_end > today());
    l.endTenancy(owner, t.tenancy_id, today());
    assert.equal(l.portfolio(owner).summary.vacant, 1);
    assert.equal(l.portfolio(owner).summary.cash, 180000);
    assert.equal(JSON.stringify(l.receipt(owner, receipt.id)), original);
    const next = l.create(owner, 'tenants', {
      name: 'Next Tenant',
      phone: '+256700000002',
      unit_id: u,
      start_date: today(),
    });
    assert.ok(next.tenancy_id);
    assert.equal(l.one('SELECT COUNT(*) n FROM reversals').n, 0);
  } finally {
    l.db.close();
  }
});
test('printer calibration PDFs are generated without any financial records', async () => {
  const { l, owner } = await estate();
  try {
    for (const paper of ['A4', '58mm', '80mm']) {
      const pdf = await printerTestPdf(paper);
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    }
    assert.equal(l.one('SELECT COUNT(*) n FROM payments').n, 0);
    assert.equal(l.one('SELECT COUNT(*) n FROM receipts').n, 0);
    await assert.rejects(() => printerTestPdf('invalid'), /Choose/);
  } finally {
    l.db.close();
  }
});

test('long receipt notes keep normal text size after automatic page breaks', async () => {
  const receipt = {
    number: 'A001',
    estate_name: 'Example Estate',
    landlord: 'Landlord',
    landlord_phone: '+256700000000',
    tenant_name: 'Tenant',
    property: 'House',
    unit: '001',
    amount: 60000,
    amount_words: 'Sixty thousand Ugandan shillings only',
    payment_date: today(),
    period_start: today(),
    period_end: addMonths(today(), 1),
    remaining: 0,
    notes: 'A detailed note about the recorded rent and agreed rental period. '.repeat(90),
  };
  const pdf = await receiptPdf(receipt);
  const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  assert.ok(
    pages >= 2 && pages <= 4,
    `Long notes fit normal-sized text on a few pages, received ${pages}`,
  );
});
