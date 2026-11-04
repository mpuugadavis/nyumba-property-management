import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp, productionAssets } from '../backend/server.mjs';
import { BusinessRecords } from '../backend/business.mjs';
import { TenantPortal } from '../backend/tenant-portal.mjs';
import { TenantLifecycle } from '../backend/tenant-lifecycle.mjs';
import { OfflineRecords } from '../backend/offline.mjs';
import {
  deriveKey,
  encrypt,
  decrypt,
  wireCommand,
  projected,
  OfflineVault,
} from '../src/offline-store.ts';
async function fixture(env = {}) {
  const db = new Ledger(),
    server = createApp(db, productionAssets('public'), { env });
  const owner = (
    await server.accounts.register(
      {
        name: 'Owner',
        email: 'offline@example.test',
        phone: '000',
        password: 'Offline testing password 2026',
      },
      'offline',
    )
  ).profile.id;
  const other = (
    await server.accounts.register(
      {
        name: 'Other',
        email: 'other@example.test',
        phone: '000',
        password: 'Other testing password 2026',
      },
      'other',
    )
  ).profile.id;
  db.run(
    'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
    owner,
    'Nyumba Plus',
    100,
    today(),
    addMonths(today(), 1),
    0,
    new Date().toISOString(),
  );
  const business = new BusinessRecords(db),
    portal = new TenantPortal(db, server.accounts, env, false),
    lifecycle = new TenantLifecycle(db, server.accounts, {}),
    offline = new OfflineRecords(db, business, portal, lifecycle);
  return { db, server, owner, other, offline, lifecycle };
}
const command = (kind, body, expected = null) => ({ id: randomUUID(), kind, body, expected });
test('offline commands sync linked properties, rooms, tenants, rent and deposits exactly once', async () => {
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const { db, owner, other, offline } = await fixture({
    CLOUD_BACKUP_PUBLIC_KEY: keys.publicKey,
    CLOUD_BACKUP_PRIVATE_KEY: keys.privateKey,
  });
  try {
    const property = command('properties', {
      name: 'Offline Court',
      address: 'Lane',
      district: 'Wakiso',
    });
    offline.apply(owner, property);
    const room = command('units', {
      property_id: `local:${property.id}:id`,
      number: 'S001',
      rent: '60000',
      unit_type: 'single',
    });
    const savedRoom = offline.apply(owner, room);
    const tenant = command(
      'tenants',
      { name: 'Offline Tenant', phone: '000', unit_id: `local:${room.id}:id`, start_date: today() },
      { unit_after: room.id },
    );
    offline.apply(owner, tenant);
    const first = command(
      'rent',
      { tenancy_id: `local:${tenant.id}:tenancy_id`, amount: '60000', payment_date: today() },
      { after: tenant.id },
    );
    const receipt = offline.apply(owner, first);
    const second = command(
      'rent',
      { tenancy_id: `local:${tenant.id}:tenancy_id`, amount: '60000', payment_date: today() },
      { after: first.id },
    );
    const next = offline.apply(owner, second);
    assert.equal(next.record.period_start, receipt.record.period_end);
    assert.equal(next.record.period_end, addMonths(today(), 2));
    assert.equal(
      offline.apply(owner, first).replayed,
      true,
      'lost response retry returns the original receipt',
    );
    assert.equal(db.one('SELECT COUNT(*) n FROM payments').n, 2);
    assert.equal(offline.apply(owner, room).record.id, savedRoom.record.id);
    assert.equal(db.one('SELECT COUNT(*) n FROM units').n, 1);
    const deposit = command(
      'deposit',
      {
        tenancy_id: `local:${tenant.id}:tenancy_id`,
        kind: 'received',
        amount: '20000',
        event_date: today(),
        notes: 'Cash deposit',
      },
      { after: second.id },
    );
    offline.apply(owner, deposit);
    offline.apply(owner, deposit);
    assert.equal(db.one('SELECT COUNT(*) n FROM deposit_events').n, 1);
    assert.throws(() => offline.apply(other, room), /Plus or Nyumba Pro/);
    assert.throws(
      () => offline.apply(owner, { ...first, body: { ...first.body, amount: '120000' } }),
      (e) => e.code === 'offline_payload_changed',
    );
    assert.ok(
      !JSON.stringify(receipt).includes('tenant_access'),
      'sync acknowledgements do not persist raw tenant setup codes',
    );
    assert.equal(
      db.one('SELECT COUNT(*) n FROM tenant_invitations').n,
      1,
      'first offline rent still prepares tenant access',
    );
    assert.ok(
      !db
        .one(
          'SELECT result FROM offline_operations WHERE owner_id=? AND command_id=?',
          owner,
          first.id,
        )
        .result.includes('tenant_access'),
    );
    assert.throws(() => offline.apply(owner, command('delete', {})), /online connection/);
  } finally {
    db.db.close();
  }
});
test('offline sync pauses stale room and rent entries and preserves pending identities for explicit review', async () => {
  const { db, owner, offline } = await fixture();
  try {
    const p = db.create(owner, 'properties', {
      name: 'Court',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    const u = db.create(owner, 'units', { property_id: p, number: '001', rent: 60000 }).id;
    const tenant = command(
      'tenants',
      { name: 'Tenant', phone: '000', unit_id: u, start_date: today() },
      offline.unitContext(owner, u),
    );
    db.edit(owner, 'units', u, { rent: 120000 });
    assert.throws(() => offline.apply(owner, tenant), /room’s details changed/);
    assert.equal(db.one('SELECT COUNT(*) n FROM tenants').n, 0);
    tenant.expected = offline.unitContext(owner, u);
    const saved = offline.apply(owner, tenant);
    const rent = command(
      'rent',
      { tenancy_id: saved.record.tenancy_id, amount: 120000, payment_date: today() },
      saved.context,
    );
    db.pay(owner, {
      tenancy_id: saved.record.tenancy_id,
      amount: 120000,
      payment_date: today(),
      auto_period: true,
      request_key: 'other-device',
    });
    assert.throws(() => offline.apply(owner, rent), /changed since/);
    assert.equal(db.one('SELECT COUNT(*) n FROM payments').n, 1);
    rent.expected = offline.context(owner, saved.record.tenancy_id);
    offline.apply(owner, rent);
    assert.equal(db.one('SELECT COUNT(*) n FROM payments').n, 2);
    db.run(
      'UPDATE landlord_subscriptions SET end_date=?,grace_days=0 WHERE owner_id=?',
      today(),
      owner,
    );
    assert.equal(
      offline.apply(owner, rent).replayed,
      true,
      'already accepted entries remain recoverable after plan expiry',
    );
    assert.throws(
      () =>
        offline.apply(
          owner,
          command('properties', { name: 'New', address: 'Lane', district: 'Wakiso' }),
        ),
      (e) => e.status === 403,
    );
  } finally {
    db.db.close();
  }
});
test('offline bootstrap and sync enforce current landlord sessions, plan eligibility and owner-scoped references', async () => {
  const { db, server, owner, other, offline } = await fixture();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const user = await server.accounts.login(
      { email: 'offline@example.test', password: 'Offline testing password 2026' },
      'login',
    );
    const free = await server.accounts.login(
      { email: 'other@example.test', password: 'Other testing password 2026' },
      'other-login',
    );
    const base = `http://127.0.0.1:${server.address().port}/api/`;
    assert.equal((await fetch(base + 'offline/bootstrap')).status, 401);
    assert.equal(
      (
        await fetch(base + 'offline/bootstrap', {
          headers: { Cookie: server.accounts.cookie(free.token) },
        })
      ).status,
      403,
    );
    const boot = await fetch(base + 'offline/bootstrap', {
      headers: { Cookie: server.accounts.cookie(user.token) },
    });
    assert.equal(boot.status, 200);
    const snapshot = await boot.json();
    assert.equal(snapshot.owner_id, owner);
    assert.ok(snapshot.portfolio.subscription.offline_enabled);
    const post = (entry) =>
      fetch(base + 'offline/sync', {
        method: 'POST',
        headers: { Cookie: server.accounts.cookie(user.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...entry, owner_id: owner }),
      });
    const p = command('properties', { name: 'Queued', address: 'Lane', district: 'Wakiso' });
    assert.equal((await post(p)).status, 201);
    assert.equal((await (await post(p)).json()).replayed, true);
    db.run(
      'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
      other,
      'Nyumba Pro',
      0,
      today(),
      addMonths(today(), 1),
      0,
      new Date().toISOString(),
    );
    const switched = await fetch(base + 'offline/sync', {
      method: 'POST',
      headers: { Cookie: server.accounts.cookie(free.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...p, owner_id: owner }),
    });
    assert.equal(
      switched.status,
      403,
      'switching account cookies cannot send an old landlord’s queue to the new account',
    );
    assert.equal(db.one('SELECT COUNT(*) n FROM properties WHERE owner_id=?', other).n, 0);
    assert.throws(
      () =>
        offline.apply(
          other,
          command('units', { property_id: `local:${p.id}:id`, number: 'X', rent: 60000 }),
        ),
      /earlier property/,
    );
    const script = await fetch(base.replace('/api/', '/') + 'offline-sw.js');
    assert.equal(script.status, 200);
    assert.equal(script.headers.get('service-worker-allowed'), '/');
  } finally {
    await new Promise((r) => server.close(r));
    db.db.close();
  }
});
test('offline cache encryption survives reopening, rejects wrong passphrases and detects tampering', async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    key = await deriveKey('Offline private testing phrase', salt);
  const data = { owner: 'a', queue: [{ amount: 60000, name: 'Private tenant' }] },
    encrypted = await encrypt(data, key);
  assert.ok(!JSON.stringify(encrypted).includes('Private tenant'));
  assert.deepEqual(
    await decrypt(encrypted, await deriveKey('Offline private testing phrase', salt)),
    data,
  );
  await assert.rejects(decrypt(encrypted, await deriveKey('Wrong offline phrase', salt)));
  await assert.rejects(
    decrypt(
      { ...encrypted, iv: (encrypted.iv[0] === 'A' ? 'B' : 'A') + encrypted.iv.slice(1) },
      key,
    ),
  );
  await assert.rejects(crypto.subtle.exportKey('raw', key));
  assert.deepEqual(
    wireCommand({ id: 'a', kind: 'rent', body: { amount: 1 }, sent: true, error: 'network' }),
    { id: 'a', kind: 'rent', body: { amount: 1 }, expected: null },
  );
});
test('offline service worker caches only public shell/assets and launches from cache without caching APIs', async () => {
  const handlers = {},
    store = new Map();
  let online = true,
    ack;
  const net = async (request) => {
    if (!online) throw Error('Offline');
    const url = typeof request === 'string' ? request : request.url;
    return new Response(
      url === '/'
        ? '<head><script src="/assets/index-a.js"></script><link href="/assets/index-a.css"></head>'
        : 'public asset',
    );
  };
  const cache = {
    addAll: async (paths) => {
      for (const path of paths) store.set(path, await net(path));
    },
    put: async (path, response) => store.set(path, response.clone()),
  };
  const context = {
    URL,
    Headers,
    Response,
    fetch: net,
    caches: {
      open: async () => cache,
      match: async (request) =>
        store.get(typeof request === 'string' ? request : new URL(request.url).pathname)?.clone(),
    },
    self: {
      location: { origin: 'https://nyumba.test' },
      addEventListener: (name, handler) => (handlers[name] = handler),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(readFileSync('public/offline-sw.js', 'utf8'), context);
  let work;
  handlers.message({
    data: { type: 'PREPARE' },
    ports: [{ postMessage: (value) => (ack = value) }],
    waitUntil: (promise) => (work = promise),
  });
  await work;
  assert.equal(ack.ok, true);
  online = false;
  let response;
  handlers.fetch({
    request: { method: 'GET', mode: 'navigate', url: 'https://nyumba.test/?view=login' },
    respondWith: (promise) => (response = promise),
  });
  const offlineHtml = await (await response).text();
  assert.ok(offlineHtml.includes('index-a.js'));
  assert.ok(offlineHtml.includes('nyumba-offline-shell'));
  response = undefined;
  handlers.fetch({
    request: { method: 'GET', mode: 'cors', url: 'https://nyumba.test/api/me' },
    respondWith: (promise) => (response = promise),
  });
  assert.equal(response, undefined);
  handlers.fetch({
    request: { method: 'POST', mode: 'cors', url: 'https://nyumba.test/api/offline/sync' },
    respondWith: (promise) => (response = promise),
  });
  assert.equal(response, undefined);
  assert.ok(
    [...store.keys()].every(
      (key) => key === '/' || key === '/favicon.svg' || key.startsWith('/assets/'),
    ),
  );
});

test('a durable encrypted queue recovers a server-accepted rent after losing its reply', async () => {
  globalThis.indexedDB = new IDBFactory();
  const { db, owner, offline } = await fixture();
  try {
    const p = db.create(owner, 'properties', {
      name: 'Court',
      address: 'Lane',
      district: 'Wakiso',
    }).id;
    const unit = db.create(owner, 'units', { property_id: p, number: '001', rent: 60000 }).id;
    const tenant = db.create(owner, 'tenants', {
      name: 'Offline Tenant',
      phone: '000',
      unit_id: unit,
      start_date: today(),
    });
    const queued = command(
      'rent',
      { tenancy_id: tenant.tenancy_id, amount: '60000', payment_date: today() },
      offline.context(owner, tenant.tenancy_id),
    );
    const captured = offline.bootstrap(owner),
      phrase = 'Synthetic durable queue phrase';
    const vault = await OfflineVault.create(
      {
        owner,
        profile: { name: 'Owner' },
        ...captured,
        queue: [{ ...queued, sent: true }],
        accepted: [],
        aliases: {},
      },
      phrase,
    );
    const first = offline.apply(owner, wireCommand(vault.data.queue[0])); // Reply is lost; leave the durable queue untouched.
    const resumed = await OfflineVault.open(phrase),
      retry = offline.apply(owner, wireCommand(resumed.data.queue[0]));
    assert.equal(retry.replayed, true);
    assert.equal(retry.record.id, first.record.id);
    assert.equal(db.one('SELECT COUNT(*) n FROM payments').n, 1);
    resumed.data.queue.shift();
    Object.assign(resumed.data, offline.bootstrap(owner));
    await resumed.save();
    const reopened = await OfflineVault.open(phrase);
    assert.equal(reopened.data.queue.length, 0);
    assert.equal(projected(reopened.data).payments.length, 1);
  } finally {
    db.db.close();
  }
});
