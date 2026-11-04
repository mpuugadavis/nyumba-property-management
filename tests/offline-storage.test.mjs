import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { OfflineVault, readEnvelope } from '../src/offline-store.ts';
// Adapter setup follows https://github.com/dumbmatter/fakeIndexedDB.
const phrase = 'Synthetic offline storage phrase';
const data = () => ({
  owner: 'owner-a',
  profile: { name: 'Private test landlord' },
  portfolio: { properties: [], units: [], tenants: [], tenancies: [], payments: [], charges: [] },
  contexts: {},
  unit_contexts: {},
  rent_contexts: {},
  captured_at: new Date().toISOString(),
  queue: [{ id: crypto.randomUUID(), kind: 'properties', body: { name: 'Private test property' } }],
  accepted: [],
  aliases: {},
});
test('encrypted IndexedDB queue reopens without loss and stale tabs cannot replace newer entries', async () => {
  globalThis.indexedDB = new IDBFactory();
  const first = await OfflineVault.create(data(), phrase);
  const raw = await readEnvelope();
  assert.ok(raw.cipher);
  assert.ok(!JSON.stringify(raw).includes('Private test'));
  await assert.rejects(OfflineVault.open('Incorrect offline phrase'), /incorrect/);
  const a = await OfflineVault.open(phrase),
    b = await OfflineVault.open(phrase);
  a.data.queue.push({
    id: crypto.randomUUID(),
    kind: 'properties',
    body: { name: 'Saved after reopening' },
  });
  await a.save();
  b.data.queue = [];
  await assert.rejects(b.save(), /Another tab changed/);
  const reopened = await OfflineVault.open(phrase);
  assert.equal(reopened.data.queue.length, 2);
  assert.equal(reopened.data.queue[1].body.name, 'Saved after reopening');
  assert.notEqual((await readEnvelope()).iv, raw.iv);
  await assert.rejects(OfflineVault.create(data(), phrase), /already exists/);
});
test('encrypted backup restoration preserves queue identities and interrupted writes preserve the stored copy', async () => {
  globalThis.indexedDB = new IDBFactory();
  const original = await OfflineVault.create(data(), phrase),
    backup = await readEnvelope();
  globalThis.indexedDB = new IDBFactory();
  const restored = await OfflineVault.restore(backup, phrase);
  assert.deepEqual(restored.data, original.data);
  const factory = globalThis.indexedDB,
    open = factory.open.bind(factory);
  factory.open = () => {
    throw new DOMException('Storage unavailable', 'QuotaExceededError');
  };
  restored.data.queue.push({
    id: crypto.randomUUID(),
    kind: 'properties',
    body: { name: 'Not yet stored' },
  });
  await assert.rejects(restored.save(), /Storage unavailable/);
  factory.open = open;
  assert.equal(
    (await OfflineVault.open(phrase)).data.queue.length,
    1,
    'the last durable copy is preserved',
  );
  globalThis.indexedDB = new IDBFactory();
  await assert.rejects(OfflineVault.restore(backup, 'Wrong backup phrase'), /incorrect/);
  assert.equal(await readEnvelope(), undefined);
});
