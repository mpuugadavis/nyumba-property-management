import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { BILLING_TERMS } from '../backend/billing.mjs';
import { Messaging } from '../backend/messaging.mjs';
import { TenantDocuments } from '../backend/documents.mjs';
import { privateFiles } from '../cloud/private-r2.mjs';
import { storageUsage, adminStorage, STORAGE_ALLOWANCES } from '../backend/storage-policy.mjs';
import { getPlans } from '../backend/plan-policy.mjs';
import { snapshot, snapshotPage, restoreSnapshot, digest } from '../cloud/backup-format.mjs';
const provider = {
  name: 'fixture',
  async createCheckout(c) {
    return { reference: c.id };
  },
};
function fixture() {
  const db = new Ledger(),
    sent = [];
  let outcome = 'sent';
  for (const id of ['a', 'b'])
    db.run(
      'INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES(?,?,?,?,?,?)',
      id,
      id + '@example.test',
      id,
      '0700000001',
      'unused',
      new Date().toISOString(),
    );
  const server = createApp(db, null, {
    env: {},
    wakeSms: async () => {},
    billingProvider: provider,
    smsProvider: {
      async send(m) {
        sent.push(m);
        return { status: outcome, id: 'provider-' + sent.length, cost: 35 };
      },
    },
  });
  return {
    db,
    server,
    b: server.billing,
    m: server.messaging,
    sent,
    setOutcome: (s) => (outcome = s),
  };
}
function plan(db, owner, name) {
  db.run(
    'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
    owner,
    name,
    name === 'Nyumba Plus' ? 100 : 0,
    today(),
    addMonths(today(), 12),
    0,
    new Date().toISOString(),
  );
}
function tenant(db, owner, property, number, phone = '0700000001', start = today()) {
  const unit = db.create(owner, 'units', { property_id: property, number, rent: 60000 }).id;
  return db.create(owner, 'tenants', {
    name: 'Tenant ' + number,
    phone,
    unit_id: unit,
    start_date: start,
  }).id;
}
async function buy(b, owner, kind, name) {
  const c = await b.checkout(owner, {
    kind,
    package: name,
    request_key: randomUUID(),
    accept_terms: true,
    terms_version: BILLING_TERMS,
  });
  b.confirm(
    {
      checkout_id: c.id,
      event_id: c.id,
      transaction_id: 'pay-' + c.id,
      status: 'paid',
      amount: c.amount,
      currency: 'UGX',
    },
    'fixture',
    'live',
  );
  return c;
}
const batch = (message, mode = 'all', extra = {}) => ({
  message,
  mode,
  request_key: randomUUID(),
  confirm: true,
  consent: true,
  ...extra,
});
const property = (db, owner, name) =>
  db.create(owner, 'properties', { name, address: 'Lane', district: 'Kampala' }).id;

test('custom broadcasts enforce ownership, consent, opt-outs, phone deduplication, segments and atomic reservations', async () => {
  const { db, b, m, sent, setOutcome } = fixture();
  try {
    plan(db, 'a', 'Nyumba Plus');
    const p = property(db, 'a', 'One'),
      p2 = property(db, 'a', 'Two'),
      foreign = property(db, 'b', 'Other');
    const a1 = tenant(db, 'a', p, '1'),
      a2 = tenant(db, 'a', p, '2', '+256700000001'),
      a3 = tenant(db, 'a', p, '3', '0700000003'),
      a4 = tenant(db, 'a', p2, '4', '0700000004'),
      other = tenant(db, 'b', foreign, '5');
    m.settings('a', { automatic: false, consent: false, optout_ids: [a3] });
    const request = batch('Hello tenants');
    const created = await m.create('a', request);
    assert.equal(
      db.one('SELECT COUNT(*) n FROM sms_batch_items WHERE batch_id=?', created.id).n,
      2,
    );
    assert.equal(b.smsBalance('a').included_remaining, 13);
    assert.equal((await m.create('a', request)).id, created.id);
    await assert.rejects(m.create('a', { ...request, message: 'Different' }), /another message/);
    await assert.rejects(m.create('a', batch('Hello', 'selected', { tenant_ids: [other] })));
    await assert.rejects(m.create('a', { ...batch('Hello'), consent: false }), /permission/);
    await m.tick();
    await m.tick();
    assert.equal(sent.length, 2);
    assert.equal(b.smsBalance('a').included_used, 2);
    const unicode = await m.create('a', batch('🙂'.repeat(36), 'building', { building_id: p }));
    assert.equal(
      db.one('SELECT COUNT(*) n FROM sms_batch_items WHERE batch_id=?', unicode.id).n,
      1,
    );
    await m.tick();
    assert.equal(b.smsBalance('a').included_used, 4);
    setOutcome('failed');
    await m.create('a', batch('Provider rejection', 'selected', { tenant_ids: [a4] }));
    await m.tick();
    assert.equal(b.smsBalance('a').included_remaining, 11);
    setOutcome('sent');
    await m.create('a', batch('Opt out before sending', 'selected', { tenant_ids: [a4] }));
    m.settings('a', { automatic: false, consent: false, optout_ids: [a3, a4] });
    await m.tick();
    assert.equal(sent.length, 4);
    assert.equal(b.smsBalance('a').included_remaining, 11);
    m.settings('a', { automatic: false, consent: false, optout_ids: [a2, a3, a4] });
    await assert.rejects(m.create('a', batch('Do not bypass shared-phone opt-out')), /No eligible/);
    assert.equal(m.overview('b').batches.length, 0);
    assert.throws(() => m.settings('a', { automatic: false, optout_ids: [other] }));
  } finally {
    db.db.close();
  }
});

test('Lifetime has zero complimentary SMS, retains purchased credits, and automatic schedules skip unfunded missed dates', async (context) => {
  const { db, b, sent } = fixture();
  let day = today();
  const originDay = day,
    realNow = Date.now();
  context.mock.timers.enable({ apis: ['Date'], now: realNow });
  const token = 'a'.repeat(64);
  const m = new Messaging(db, b, { day: () => day, deliveryToken: token });
  try {
    await buy(b, 'a', 'lifetime', 'Nyumba Lifetime');
    assert.equal(b.smsBalance('a').monthly_allowance, 0);
    const future = (d) =>
      new Date(Date.parse(originDay + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
    const p = property(db, 'a', 'Estate'),
      id = tenant(db, 'a', p, '1', '0700000001', addMonths(future(1), -1)),
      tenancy = db.one('SELECT id FROM tenancies WHERE tenant_id=?', id).id;
    context.mock.timers.setTime(realNow + 86400000);
    db.generate('a', future(1));
    context.mock.timers.setTime(realNow);
    const charge = db.openCharges('a', tenancy).find((c) => c.due_date === future(1));
    assert.ok(charge);
    db.run(
      'INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,?)',
      randomUUID(),
      'a',
      charge.id,
      'one-day',
      day,
      new Date().toISOString(),
    );
    m.settings('a', { automatic: true, consent: true, optout_ids: [] });
    await m.enqueueDay();
    await m.tick();
    assert.equal(sent.length, 0);
    assert.equal(m.overview('a').settings.automatic, 1);
    assert.equal(m.overview('a').automation[0].status, 'insufficient_credits');
    const purchase = await buy(b, 'a', 'sms', 'starter');
    assert.equal(b.smsBalance('a').purchased_balance, 20);
    await m.enqueueDay();
    await m.tick();
    assert.equal(sent.length, 0, 'top-up cannot replay the skipped reminder');
    day = future(2);
    context.mock.timers.setTime(realNow + 2 * 86400000);
    await m.enqueueDay();
    await m.tick();
    await m.tick();
    assert.equal(sent.length, 1);
    assert.equal(b.smsBalance('a').purchased_balance, 19);
    const row = db.one("SELECT * FROM sms_usage WHERE status='sent'");
    const payload = {
      MsgFollowUpUniqueCode: row.provider_id,
      number: row.recipient.slice(1),
      Status: 'Success',
      deliveryDate: new Date().toISOString(),
    };
    assert.throws(() => m.delivery('wrong', payload), /authorization/);
    m.delivery(token, payload);
    m.delivery(token, payload);
    m.delivery(token, { ...payload, Status: 'Failed' });
    assert.equal(
      db.one('SELECT status FROM sms_delivery WHERE usage_id=?', row.id).status,
      'delivered',
    );
    assert.equal(b.smsBalance('a').purchased_balance, 19);
    assert.equal(
      db.one('SELECT version FROM billing_terms_acceptances WHERE checkout_id=?', purchase.id)
        .version,
      BILLING_TERMS,
    );
    assert.deepEqual(
      getPlans(db).map((p) => p.monthly_sms),
      [0, 15, 30, 0],
    );
    assert.deepEqual(
      getPlans(db).map((p) => p.storage_bytes),
      Object.values(STORAGE_ALLOWANCES),
    );
  } finally {
    db.db.close();
  }
});

function wrap(db) {
  return {
    exec: (s) => db.exec(s),
    prepare: (s) => db.prepare(s),
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
test('R2 documents reserve concurrent quota, remain private, recover from independent encrypted copies, and restore with database metadata', async () => {
  const { db } = fixture(),
    objects = new Map(),
    copies = new Map();
  let reject = false;
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const bucket = {
    async put(key, bytes) {
      if (reject) throw Error('fixture failure');
      objects.set(key, Buffer.from(bytes));
      return { size: bytes.length };
    },
    async get(key) {
      const b = objects.get(key);
      return b
        ? {
            size: b.length,
            async arrayBuffer() {
              return Uint8Array.from(b).buffer;
            },
          }
        : null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async list() {
      return {
        objects: [...objects].map(([key, b]) => ({ key, size: b.length })),
        truncated: false,
      };
    },
  };
  const backup = {
    async put(k, b) {
      copies.set(k, Buffer.from(b));
    },
    async get(k) {
      if (!copies.has(k)) throw Error('missing');
      return copies.get(k);
    },
    async list() {
      return [];
    },
    async remove(keys) {
      for (const k of keys) copies.delete(k);
    },
  };
  const env = {
    DOCUMENTS_R2: bucket,
    CLOUD_BACKUP_PUBLIC_KEY: keys.publicKey,
    CLOUD_BACKUP_PRIVATE_KEY: keys.privateKey,
  };
  const adapter = privateFiles(wrap(db.db), env, backup),
    docs = new TenantDocuments(db, { storage: adapter });
  let restored;
  try {
    const t = db.create('a', 'tenants', { name: 'Private tenant', phone: '0700000001' }).id;
    db.run(
      'INSERT INTO billing_config VALUES(1,?)',
      JSON.stringify({ storage_allowances: { ...STORAGE_ALLOWANCES, 'Nyumba Free': 50 } }),
    );
    const bytes = Buffer.alloc(32);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
    const body = {
      name: 'photo.png',
      kind: 'tenant_photo',
      content_type: 'image/png',
      content_base64: bytes.toString('base64'),
      consent: true,
    };
    const attempts = await Promise.allSettled([
      docs.upload('a', t, body),
      docs.upload('a', t, body),
    ]);
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
    const doc = attempts.find((r) => r.status === 'fulfilled').value;
    assert.equal(storageUsage(db, 'a').used, 32);
    assert.equal(storageUsage(db, 'a').remaining, 18);
    for(const [allocation,warning] of [[40,'low'],[33,'critical'],[32,'full']]){
      db.run('UPDATE billing_config SET settings=? WHERE id=1',JSON.stringify({storage_allowances:{...STORAGE_ALLOWANCES,'Nyumba Free':allocation}}));
      assert.equal(storageUsage(db,'a').warning,warning);
    }
    db.run('UPDATE billing_config SET settings=? WHERE id=1',JSON.stringify({storage_allowances:{...STORAGE_ALLOWANCES,'Nyumba Free':50}}));

    assert.equal(adminStorage(db, () => false, 'r2').actual_r2_bytes, 32);
    await assert.rejects(docs.download('b', doc.id), /not found/);
    objects.clear();
    assert.deepEqual((await docs.download('a', doc.id)).bytes, bytes);
    const manifest = snapshot(wrap(db.db)),
      parts = new Map();
    manifest.parts = [];
    for (const table of manifest.tables) {
      let after = 0;
      while (true) {
        const page = snapshotPage(wrap(db.db), table, after);
        if (!page.rows.length) break;
        const raw = Buffer.from(JSON.stringify({ rows: page.rows })),
          key = randomUUID();
        parts.set(key, raw);
        manifest.parts.push({ key, table: table.name, hash: digest(raw), rows: page.rows.length });
        after = page.after;
      }
    }
    restored = new DatabaseSync(':memory:');
    await restoreSnapshot(wrap(restored), manifest, async (p) => parts.get(p.key));
    const restoredLedger = new Ledger({ db: restored }),
      restoredAdapter = privateFiles(wrap(restored), env, backup),
      restoredDocs = new TenantDocuments(restoredLedger, { storage: restoredAdapter });
    assert.deepEqual(
      (await restoredDocs.download('a', doc.id)).bytes,
      bytes,
      'restored metadata can recover documents after losing R2',
    );
    await docs.delete('a', doc.id);
    assert.equal(storageUsage(db, 'a').used, 0);
    reject = true;
    await assert.rejects(docs.upload('a', t, body), /upload failed/);
    assert.equal(storageUsage(db, 'a').used, 0);
    await assert.rejects(docs.download('a', doc.id), /not found/);
    reject = false;
    const large = randomBytes(3 * 1024 ** 2),
      key = 'r2/tenant-documents/multipart-fixture';
    await adapter.put(key, large, 'application/pdf');
    assert.equal(db.one('SELECT COUNT(*) n FROM r2_backup_parts WHERE object_key=?', key).n, 2);
    assert.ok([...copies.values()].every((b) => b.length < 4 * 1024 ** 2));
    objects.clear();
    assert.deepEqual(await adapter.get(key), large);
    await adapter.delete(key);
    db.run(
      'UPDATE r2_objects SET created_at=? WHERE object_key=?',
      new Date(Date.now() - 4 * 86400000).toISOString(),
      key,
    );
    await adapter.reconcile();
    assert.equal(db.one('SELECT COUNT(*) n FROM r2_backup_parts WHERE object_key=?', key).n, 0);
  } finally {
    restored?.close();
    db.db.close();
  }
});
