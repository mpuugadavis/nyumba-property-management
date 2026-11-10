import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { TenantPortal } from '../backend/tenant-portal.mjs';
import { TenantLifecycle } from '../backend/tenant-lifecycle.mjs';

test('activated tenants sign in by full name; duplicate identities never select another account', async () => {
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const env = {
    CLOUD_BACKUP_PUBLIC_KEY: keys.publicKey,
    CLOUD_BACKUP_PRIVATE_KEY: keys.privateKey,
  };
  const db = new Ledger();
  const server = createApp(db, null, { env });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = (path, body, cookie = '') =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const portal = new TenantPortal(db, server.accounts, env, false);
  const password = 'A synthetic tenant passphrase';
  let serial = 0;
  async function owner(email) {
    const r = await server.accounts.register(
      { email, name: 'Synthetic landlord', phone: '+256700000000', password },
      email,
    );
    const id = r.profile.id;
    db.run(
      'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
      id,
      'Nyumba Plus',
      100,
      today(),
      addMonths(today(), 12),
      0,
      new Date().toISOString(),
    );
    const p = db.create(id, 'properties', {
      name: 'Synthetic Court',
      address: 'Kampala',
      district: 'Kampala',
    }).id;
    return { id, p };
  }
  async function tenant(o, name, phone, activate = true) {
    const u = db.create(o.id, 'units', {
      property_id: o.p,
      number: String(++serial),
      rent: 60000,
    }).id;
    const id = db.create(o.id, 'tenants', { name, phone }).id;
    const n = db.create(o.id, 'tenancies', {
      unit_id: u,
      tenant_id: id,
      start_date: today(),
      rent: 60000,
      frequency: 1,
    }).id;
    db.pay(o.id, {
      tenancy_id: n,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'name-login-' + serial,
    });
    const invitation = portal.issue(o.id, id);
    if (activate)
      await portal.activate(
        { code: invitation.code, password, confirm_password: password },
        'activation-' + serial,
      );
    return { id, ref: invitation.account_ref };
  }
  try {
    const a = await owner('name-a@example.test'),
      b = await owner('name-b@example.test');
    const sarah = await tenant(a, 'Sarah  Nakato', '+256700000001');
    const login = await call('tenant/login', { identifier: '  sArAh   nAkAtO  ', password });
    assert.equal(login.status, 200, await login.clone().text());
    assert.equal((await login.json()).id, sarah.id);
    const cookie = login.headers
      .getSetCookie()
      .find((c) => c.startsWith('nyumba_tenant_session='))
      .split(';')[0];
    assert.equal((await call('tenant/history', null, cookie)).status, 200);
    assert.equal((await call('portfolio', null, cookie)).status, 403);
    assert.equal(
      (await call('tenant/login', { account_ref: sarah.ref.toLowerCase(), password })).status,
      200,
      'old clients remain compatible',
    );
    assert.equal((await call('tenant/login', { identifier: sarah.ref, password })).status, 200);
    const unactivated = await tenant(a, 'Not Activated', '+256700000002', false);
    assert.equal(
      (await call('tenant/login', { identifier: 'Not Activated', password })).status,
      401,
    );
    assert.equal(
      (await call('tenant/login', { account_ref: unactivated.ref, password })).status,
      401,
    );
    const johnA = await tenant(a, 'Musoke John', '+256765636690');
    const johnB = await tenant(b, 'Musoke John', '+256765636691');
    const ambiguous = await call('tenant/login', { identifier: 'Musoke John', password });
    assert.equal(
      ambiguous.status,
      401,
      'same name and same password must not pick the first account',
    );
    const wrong = await call('tenant/login', { identifier: 'Nobody Else', password });
    assert.deepEqual(
      (await ambiguous.json()).error,
      (await wrong.json()).error,
      'no duplicate-name disclosure',
    );
    const distinguished = await call('tenant/login', {
      identifier: 'musoke john',
      phone: '0765 636691',
      password,
    });
    assert.equal(distinguished.status, 200);
    assert.equal((await distinguished.json()).id, johnB.id);
    assert.equal(
      (
        await portal.login(
          { identifier: 'Musoke John', phone: '+256 (765) 636690', password },
          'phone-format',
        )
      ).profile.id,
      johnA.id,
    );
    assert.equal(
      (await call('tenant/login', { identifier: 'Musoke John', phone: '0700000000', password }))
        .status,
      401,
    );
    assert.equal(
      (await call('tenant/login', { identifier: 'Sarah Nakato', phone: '0700000000', password }))
        .status,
      401,
    );
    assert.equal(
      (await call('tenant/login', { identifier: 'Sarah Nakato', password: 'wrong' })).status,
      401,
    );
    await tenant(b, 'Musoke John', '+256765636691');
    assert.equal(
      (await call('tenant/login', { identifier: 'Musoke John', phone: '0765636691', password }))
        .status,
      401,
      'same name and phone still require account reference',
    );
    assert.equal((await call('tenant/login', { identifier: johnB.ref, password })).status, 200);
    db.run('UPDATE tenants SET name=? WHERE id=?', 'Sarah Namutebi', sarah.id);
    assert.equal(
      (await portal.login({ identifier: 'Sarah Namutebi', password }, 'renamed')).profile.id,
      sarah.id,
    );
    await assert.rejects(
      portal.login({ identifier: 'Sarah Nakato', password }, 'old-name'),
      (e) => e.status === 401,
    );
    const lifecycle = new TenantLifecycle(db, server.accounts, { delete: async () => {} });
    lifecycle.archive(a.id, sarah.id);
    assert.equal(
      (await portal.login({ identifier: 'Sarah Namutebi', password }, 'archived')).profile.id,
      sarah.id,
      'archival grace still applies',
    );
    db.run(
      'UPDATE tenant_lifecycle SET portal_until=? WHERE tenant_id=?',
      addMonths(today(), -1),
      sarah.id,
    );
    await assert.rejects(
      portal.login({ identifier: 'Sarah Namutebi', password }, 'expired'),
      (e) => e.status === 403,
    );
    await assert.rejects(
      portal.login({ identifier: "' OR 1=1 --", password }, 'injection'),
      (e) => e.status === 401,
    );
    await assert.rejects(
      portal.login({ identifier: 'x'.repeat(201), password }, 'long-name'),
      (e) => e.status === 401,
    );
    for (let i = 0; i < 15; i++)
      await assert.rejects(
        portal.login({ identifier: 'Rate Limit Name', password: 'wrong' }, 'limited-ip'),
        (e) => e.status === 401,
      );
    await assert.rejects(
      portal.login({ identifier: 'rate limit name', password: 'wrong' }, 'limited-ip'),
      (e) => e.status === 429,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.db.close();
  }
});
