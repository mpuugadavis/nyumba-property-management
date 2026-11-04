import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { TenantPortal } from '../backend/tenant-portal.mjs';
import { receiptPdf } from '../backend/pdf.mjs';
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const env = { CLOUD_BACKUP_PUBLIC_KEY: keys.publicKey, CLOUD_BACKUP_PRIVATE_KEY: keys.privateKey };
const paid = (db, owner) =>
  db.run(
    'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?)',
    owner,
    'Nyumba Plus',
    100,
    today(),
    addMonths(today(), 12),
    0,
    new Date().toISOString(),
  );
test('tenant setup, private history, PDF ownership, persistent cookies and replacement code recovery over HTTP', async () => {
  const db = new Ledger(),
    server = createApp(db, null, { env });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (p, b, c = '') =>
    fetch(base + '/api/' + p, {
      method: b === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: c },
      ...(b === undefined ? {} : { body: JSON.stringify(b) }),
    });
  const json = async (p, b, c) => {
    const r = await call(p, b, c);
    assert.ok(r.ok, await r.clone().text());
    return r.json();
  };
  const password = 'A private landlord test password';
  const reg = await call('register', {
    name: 'Synthetic Owner',
    email: 'portal@nyumba.test',
    phone: '+256700000001',
    password,
  });
  const owner = (await reg.json()).id,
    cookie = reg.headers
      .getSetCookie()
      .find((c) => c.startsWith('nyumba_session='))
      .split(';')[0];
  try {
    paid(db, owner);
    const property = db.create(owner, 'properties', {
      name: 'Private Court',
      address: 'Test',
      district: 'Kampala',
    }).id;
    const make = async (num) => {
      const unit = db.create(owner, 'units', {
        property_id: property,
        number: num,
        rent: 60000,
      }).id;
      const tenant = db.create(owner, 'tenants', {
        name: 'Synthetic Tenant ' + num,
        phone: '+256700000002',
      }).id;
      const rental = db.create(owner, 'tenancies', {
        unit_id: unit,
        tenant_id: tenant,
        start_date: today(),
        rent: 60000,
        frequency: 1,
      }).id;
      const receipt = await json(
        'payments',
        {
          tenancy_id: rental,
          amount: 60000,
          payment_date: today(),
          auto_period: true,
          request_key: 'portal-' + num,
        },
        cookie,
      );
      return { tenant, rental, receipt };
    };
    const a = await make('001'),
      b = await make('002'),
      code = a.receipt.tenant_access.code;
    assert.match(code, /^NY-(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/);
    assert.ok(
      !db.one('SELECT snapshot FROM receipts WHERE id=?', a.receipt.id).snapshot.includes(code),
    );
    assert.ok(
      !db
        .one('SELECT encrypted_code FROM tenant_invitations WHERE tenant_id=?', a.tenant)
        .encrypted_code.toString()
        .includes(code),
    );
    assert.equal((await call('tenant/history')).status, 401);
    assert.equal((await call('tenant/setup/check', { code: 'bad' })).status, 401);
    const setup = await json('tenant/setup/check', { code });
    assert.equal(setup.account_ref, a.receipt.tenant_access.account_ref);
    assert.equal(
      (
        await call('tenant/setup/activate', {
          code,
          password: 'long tenant password',
          confirm_password: 'different',
        })
      ).status,
      400,
    );
    const activation = await call('tenant/setup/activate', {
      code,
      password: 'long tenant password',
      confirm_password: 'long tenant password',
    });
    assert.equal(activation.status, 200, await activation.clone().text());
    const set = activation.headers
        .getSetCookie()
        .find((c) => c.startsWith('nyumba_tenant_session=')),
      tc = set.split(';')[0];
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Strict/);
    assert.match(set, /Max-Age=34560000/);
    assert.equal((await call('tenant/setup/check', { code })).status, 401);
    assert.equal((await json('me', undefined, tc)).role, 'tenant');
    const history = await json('tenant/history', undefined, tc);
    db.db.exec('CREATE TABLE future_auth_secrets(owner_id TEXT, password_hash TEXT)');
    db.run('INSERT INTO future_auth_secrets VALUES(?,?)', owner, 'must-not-export');
    const exported = await json('account/export', undefined, cookie);
    assert.ok(exported.records.receipts.some((r) => r.id === a.receipt.id));
    assert.ok(exported.records.tenant_accounts.some((r) => r.account_ref === setup.account_ref));
    for (const name of [
      'tenant_delete_codes',
      'tenant_imports',
      'account_tokens',
      'sessions',
      'future_auth_secrets',
      'admin_recovery_codes',
      'admin_email_changes',
    ])
      assert.ok(!(name in exported.records), name + ' excluded from export');
    assert.ok(!JSON.stringify(exported).includes('password_hash'));
    assert.ok(!JSON.stringify(exported).includes('must-not-export'));
    assert.ok(!JSON.stringify(exported).includes('token_hash'));
    assert.equal(history.total, 1);
    assert.equal(history.profile.name, 'Synthetic Tenant 001');
    assert.equal(history.profile.phone, '+256700000002');
    assert.equal(history.profile.landlord_name, 'Synthetic Owner');
    assert.equal(history.profile.estate_name, 'Synthetic Owner');
    assert.ok(!('password_hash' in history.profile));
    const renewed = await call('me', undefined, tc);
    assert.match(renewed.headers.get('set-cookie'), /Max-Age=34560000/);
    assert.equal(history.receipts[0].id, a.receipt.id);
    assert.ok(!JSON.stringify(history).includes(code));
    assert.ok(!('notes_history' in history.receipts[0]));
    for (const path of ['portfolio', 'tenants', 'admin/overview', 'documents', 'deposits'])
      assert.equal((await call(path, undefined, tc)).status, 403, path);
    assert.equal((await call('payments', { amount: 1 }, tc)).status, 403);
    assert.equal((await call('receipts/' + b.receipt.id, undefined, tc)).status, 404);
    assert.equal((await call('receipts/' + b.receipt.id + '/pdf', undefined, tc)).status, 404);
    const pdf = await call('receipts/' + a.receipt.id + '/pdf?paper=58mm', undefined, tc);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    const reprint = await json('receipts/' + a.receipt.id, undefined, cookie);
    assert.ok(!reprint.tenant_access.code);
    assert.equal(reprint.tenant_access.activated, true);
    assert.equal(
      (await call('tenants/' + a.tenant + '/access', { password: 'incorrect' }, cookie)).status,
      403,
    );
    const replacement = await json('tenants/' + a.tenant + '/access', { password }, cookie);
    const another = await json('tenants/' + a.tenant + '/access', { password }, cookie);
    assert.equal((await call('tenant/setup/check', { code: replacement.code })).status, 401);
    assert.equal(
      (await call('me', undefined, tc)).status,
      200,
      'existing device works until replacement redeemed',
    );
    const reset = await call('tenant/setup/activate', {
      code: another.code,
      password: 'replacement tenant password',
      confirm_password: 'replacement tenant password',
    });
    assert.equal(reset.status, 200);
    assert.equal((await call('me', undefined, tc)).status, 401);
    assert.equal(
      (
        await call('tenant/login', {
          account_ref: setup.account_ref,
          password: 'long tenant password',
        })
      ).status,
      401,
    );
    const signed = await call('tenant/login', {
      account_ref: setup.account_ref,
      password: 'replacement tenant password',
    });
    assert.equal(signed.status, 200);
    const newCookie = signed.headers
      .getSetCookie()
      .find((c) => c.startsWith('nyumba_tenant_session='))
      .split(';')[0];
    assert.equal((await call('logout', {}, newCookie)).status, 200);
    assert.equal((await call('me', undefined, newCookie)).status, 401);
    const resumed = await call('tenant/login', {
      account_ref: setup.account_ref,
      password: 'replacement tenant password',
    });
    const resumedCookie = resumed.headers
      .getSetCookie()
      .find((c) => c.startsWith('nyumba_tenant_session='))
      .split(';')[0];
    db.run(
      'UPDATE tenancies SET start_date=?,billing_start=? WHERE id=?',
      addMonths(today(), -1),
      addMonths(today(), -1),
      a.rental,
    );
    assert.equal(
      (await call('tenancies/' + a.rental + '/end', { end_date: today() }, cookie)).status,
      200,
    );
    assert.equal(
      (await call('me', undefined, resumedCookie)).status,
      401,
      'landlord move-out immediately revokes tenant access',
    );
    assert.equal(
      (await call('receipts/' + a.receipt.id + '/pdf', undefined, resumedCookie)).status,
      401,
    );
    // Removing personal details blocks future code claims and account access, but keeps cash records.
    db.run(
      "INSERT INTO tenant_lifecycle(tenant_id,owner_id,state) VALUES(?,?,'personal_details_removed')",
      a.tenant,
      owner,
    );
    assert.equal(
      (
        await call('tenant/login', {
          account_ref: setup.account_ref,
          password: 'replacement tenant password',
        })
      ).status,
      403,
    );
    assert.equal((await call('tenants/' + a.tenant + '/access', { password }, cookie)).status, 403);
    assert.equal(db.one('SELECT COUNT(*) n FROM payments').n, 2);
  } finally {
    await new Promise((r) => server.close(r));
    db.db.close();
  }
});
test('setup codes are idempotent and owner scoped; sessions follow tenancy continuity and Uganda move-out dates', async () => {
  const db = new Ledger(),
    server = createApp(db, null, { env });
  const { profile } = await server.accounts.register(
    {
      name: 'Owner',
      email: 'portal-unit@nyumba.test',
      phone: '+256700000001',
      password: 'A private landlord password',
    },
    'unit',
  );
  const owner = profile.id,
    p = new TenantPortal(db, server.accounts, env, true);
  paid(db, owner);
  try {
    const property = db.create(owner, 'properties', {
      name: 'Court',
      address: 'Test',
      district: 'Kampala',
    }).id;
    const unit = db.create(owner, 'units', {
      property_id: property,
      number: '001',
      rent: 60000,
    }).id;
    const tenant = db.create(owner, 'tenants', { name: 'Tenant', phone: '+256700000002' }).id;
    assert.throws(() => p.issue(owner, tenant), /first rent/);
    const rental = db.create(owner, 'tenancies', {
      unit_id: unit,
      tenant_id: tenant,
      start_date: today(),
      rent: 60000,
      frequency: 1,
    }).id;
    const r = p.ensureFirst(
      owner,
      db.pay(owner, {
        tenancy_id: rental,
        amount: 60000,
        payment_date: today(),
        auto_period: true,
        request_key: 'first',
      }),
    );
    assert.equal(
      p.ensureFirst(owner, db.receipt(owner, r.id)).tenant_access.code,
      r.tenant_access.code,
    );
    for (const paper of ['A4', '58mm', '80mm']) {
      const pdf = await receiptPdf(
        {
          ...r,
          tenant_access: {
            ...r.tenant_access,
            url: 'https://nyumba-rent.mpuugadavis67.workers.dev',
          },
        },
        paper,
      );
      assert.equal(
        (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length,
        1,
        `First receipt and setup instructions fit one ${paper} page`,
      );
    }
    assert.throws(() => p.issue('other-owner', tenant), /not found/i);
    db.run('UPDATE tenant_invitations SET expires_at=0 WHERE tenant_id=?', tenant);
    assert.throws(() => p.checkSetup({ code: r.tenant_access.code }, 'unit'), /expired/);
    assert.ok(!p.decorate(owner, r).tenant_access.code);
    const second = p.ensureFirst(
      owner,
      db.pay(owner, {
        tenancy_id: rental,
        amount: 60000,
        payment_date: today(),
        auto_period: true,
        request_key: 'second',
      }),
    );
    assert.ok(!second.tenant_access);
    const fresh = p.issue(owner, tenant);
    const signed = await p.activate(
      {
        code: fresh.code,
        password: 'Persistent tenant password',
        confirm_password: 'Persistent tenant password',
      },
      'persistent',
    );
    const cookie = p.cookie(signed.token);
    assert.equal(p.session(cookie).expires_at, 0, 'open-ended tenancy has no timed server expiry');
    const clock = Date.now;
    try {
      Date.now = () => clock() + 45 * 86400000;
      assert.ok(p.session(cookie), 'still signed in after the former 30-day limit');
    } finally {
      Date.now = clock;
    }
    // Simulate a previously issued 30-day session during the one-time policy upgrade.
    db.run('DELETE FROM tenant_session_policy');
    db.run('UPDATE tenant_sessions SET expires_at=?', Date.now() + 86400000);
    const migrated = new TenantPortal(db, server.accounts, env, true);
    assert.equal(migrated.session(cookie).expires_at, 0);
    db.run(
      'UPDATE tenancies SET start_date=?,billing_start=? WHERE id=?',
      addMonths(today(), -1),
      addMonths(today(), -1),
      rental,
    );
    const unit2 = db.create(owner, 'units', {
      property_id: property,
      number: '002',
      rent: 60000,
    }).id;
    const rental2 = db.create(owner, 'tenancies', {
      unit_id: unit2,
      tenant_id: tenant,
      start_date: addMonths(today(), -1),
      rent: 60000,
      frequency: 1,
    }).id;
    db.endTenancy(owner, rental, today());
    p.refreshSessions(tenant, owner);
    assert.ok(
      p.session(cookie),
      'ending one room does not sign out a tenant with another current tenancy',
    );
    const tomorrow = new Date(Date.parse(today() + 'T12:00:00Z') + 86400000)
      .toISOString()
      .slice(0, 10);
    db.endTenancy(owner, rental2, tomorrow);
    p.refreshSessions(tenant, owner);
    const cutoff = Date.parse(tomorrow + 'T00:00:00+03:00');
    assert.equal(
      p.session(cookie).expires_at,
      cutoff,
      'scheduled move-out expires at Uganda midnight',
    );
    try {
      Date.now = () => cutoff + 1;
      assert.equal(
        p.session(cookie),
        null,
        'scheduled termination blocks the saved session even with no earlier requests',
      );
      p.refreshSessions(tenant, owner);
    } finally {
      Date.now = clock;
    }
    assert.equal(p.session(cookie), null, 'expired sessions cannot revive');
    db.endTenancy(owner, rental2, today());
    p.refreshSessions(tenant, owner);
    await assert.rejects(
      p.login({ account_ref: fresh.account_ref, password: 'Persistent tenant password' }, 'ended'),
      /access has ended/,
    );
    assert.throws(() => p.issue(owner, tenant), /access has ended/);
    assert.equal(
      db.one('SELECT COUNT(*) n FROM payments').n,
      2,
      'ending access preserves all cash records',
    );
    assert.match(p.cookie('test'), /Secure/);
  } finally {
    db.db.close();
  }
});

test('deletion immediately frees same-day and future rooms, preserves receipts and allows three calendar months of portal access', async () => {
  const db = new Ledger(),
    server = createApp(db, null, { env });
  const { profile, token } = await server.accounts.register(
    {
      email: 'grace@nyumba.test',
      name: 'Owner',
      phone: '+256700000001',
      password: 'Grace policy password 2026',
    },
    'grace',
  );
  const owner = profile.id,
    p = new TenantPortal(db, server.accounts, env, true);
  const { TenantLifecycle } = await import('../backend/tenant-lifecycle.mjs');
  const life = new TenantLifecycle(db, server.accounts, {});
  paid(db, owner);
  const property = db.create(owner, 'properties', {
    name: 'Court',
    address: 'Lane',
    district: 'Wakiso',
  }).id;
  const unit = db.create(owner, 'units', { property_id: property, number: '001', rent: 60000 }).id;
  const tenant = db.create(owner, 'tenants', { name: 'Grace tenant', phone: '+256700000002' }).id;
  const tenancy = db.create(owner, 'tenancies', {
    tenant_id: tenant,
    unit_id: unit,
    start_date: today(),
    rent: 60000,
    frequency: 1,
  }).id;
  const receipt = p.ensureFirst(
    owner,
    db.pay(owner, {
      tenancy_id: tenancy,
      amount: 60000,
      payment_date: today(),
      auto_period: true,
      request_key: 'grace-first',
    }),
  );
  const signed = await p.activate(
    {
      code: receipt.tenant_access.code,
      password: 'Grace tenant password 2026',
      confirm_password: 'Grace tenant password 2026',
    },
    'activate-grace',
  );
  const cookie = p.cookie(signed.token),
    ref = p.profile(tenant).account_ref,
    original = JSON.stringify(db.receipt(owner, receipt.id));
  assert.throws(() => life.archive('other-owner', tenant));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/tenants/${tenant}/archive`,
    {
      method: 'POST',
      headers: { Cookie: server.accounts.cookie(token), 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  assert.equal(response.status, 200);
  const archived = await response.json();
  assert.equal(archived.portal_until, addMonths(today(), 3));
  assert.equal(db.portfolio(owner).summary.occupied, 0);
  assert.equal(JSON.stringify(db.receipt(owner, receipt.id)), original);
  assert.ok(p.session(cookie));
  const until = Date.parse(archived.portal_until + 'T00:00:00+03:00');
  assert.equal(p.session(cookie).expires_at, until);
  assert.ok(
    (await p.login({ account_ref: ref, password: 'Grace tenant password 2026' }, 'grace-login'))
      .token,
  );
  const other = db.create(owner, 'tenants', { name: 'New tenant', phone: '+256700000003' }).id;
  const future = db.create(owner, 'tenancies', {
    tenant_id: other,
    unit_id: unit,
    start_date: addMonths(today(), 1),
    rent: 60000,
    frequency: 1,
  }).id;
  life.archive(owner, other);
  assert.equal(db.owned('tenancies', future, owner).cancelled_at, today());
  life.restore(owner, other);
  db.create(owner, 'tenancies', {
    tenant_id: other,
    unit_id: unit,
    start_date: today(),
    rent: 60000,
    frequency: 1,
  });
  assert.throws(
    () =>
      db.preview(owner, {
        tenancy_id: tenancy,
        amount: 60000,
        auto_period: true,
        payment_date: today(),
      }),
    /cancelled/,
  );
  const clock = Date.now;
  try {
    Date.now = () => until - 1;
    assert.ok(p.session(cookie));
    Date.now = () => until;
    assert.equal(p.session(cookie), null);
    await assert.rejects(
      p.login({ account_ref: ref, password: 'Grace tenant password 2026' }, 'expired-grace'),
      /access has ended/,
    );
  } finally {
    Date.now = clock;
    await new Promise((r) => server.close(r));
    db.db.close();
  }
});
