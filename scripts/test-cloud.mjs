// Only the isolated local Wrangler runtime is allowed. No public service is mutated.
import assert from 'node:assert/strict';
import { Ledger, today } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
import { cloudSnapshot } from './cloud-snapshot.mjs';
import { randomUUID } from 'node:crypto';
const base = 'http://127.0.0.1:8789';
const call = (path, body, token, method) =>
  fetch(base + path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ledger = new Ledger();
const accounts = new Accounts(ledger);
try {
  const email = 'cloud-test@example.test',
    password = 'Cloud test secure passphrase 123';
  const registered = await accounts.register(
    { name: 'Cloud Test', email, password, phone: '+256700000000' },
    'local',
  );
  const status = await (await call('/_migration/status', undefined, 'nyumba-local-test')).json();
  if (!status.landlords) {
    const imported = await call(
      '/_migration/import',
      cloudSnapshot(ledger.db),
      'nyumba-local-test',
    );
    assert.equal(imported.status, 200, await imported.text());
  }
  const login = await call('/api/mobile/login', { email, password });
  assert.equal(login.status, 200, await login.clone().text());
  const session = await login.json();
  const token = session.token;
  assert.match(token, /^[a-f0-9]{64}$/);
  const property = await (
    await call(
      '/api/properties',
      {
        name: 'Cloud Court ' + randomUUID(),
        address: 'Synthetic Road',
        district: 'Wakiso',
        unit_count: 2,
        unit_start: 1,
        unit_padding: 3,
        single_rent: 60000,
        double_rent: 100000,
      },
      token,
    )
  ).json();
  assert.ok(property.id);
  const portfolio = await (await call('/api/portfolio', undefined, token)).json();
  const units = portfolio.units.filter((u) => u.property_id === property.id);
  assert.deepEqual(units.map((u) => u.number).sort(), ['001', '002']);
  const tenant = await (
    await call('/api/tenants', { name: 'Synthetic Cloud Tenant', phone: '+256700000001' }, token)
  ).json();
  const tenancy = await (
    await call(
      '/api/tenancies',
      {
        tenant_id: tenant.id,
        unit_id: units[0].id,
        start_date: today(),
        billing_start: today(),
        rent: 60000,
        frequency: 1,
      },
      token,
    )
  ).json();
  const body = {
    tenancy_id: tenancy.id,
    amount: 150000,
    payment_date: today(),
    auto_period: true,
    request_key: randomUUID(),
  };
  const preview = await (await call('/api/payments/preview', body, token)).json();
  assert.equal(preview.months_covered, 3);
  assert.equal(preview.remaining, 30000);
  const saved = await call('/api/payments', body, token);
  assert.equal(saved.status, 201, await saved.clone().text());
  const receipt = await saved.json();
  assert.match(receipt.number, /^A\d+$/);
  assert.equal(receipt.remaining, 30000);
  const replay = await (await call('/api/payments', body, token)).json();
  assert.equal(replay.id, receipt.id);
  const pdf = await call('/api/receipts/' + receipt.id + '/pdf', undefined, token);
  assert.equal(pdf.status, 200);
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  );
  const document = {
    name: 'synthetic.png',
    content_type: 'image/png',
    kind: 'tenant_photo',
    consent: true,
    content_base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString('base64'),
  };
  const upload = await call('/api/tenants/' + tenant.id + '/documents', document, token);
  assert.equal(upload.status, 201, await upload.clone().text());
  const file = await upload.json();
  const downloaded = await call('/api/documents/' + file.id, undefined, token);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(
    Buffer.from(await downloaded.arrayBuffer()),
    Buffer.from(document.content_base64, 'base64'),
  );
  assert.equal((await call('/api/documents/' + file.id, undefined, '0'.repeat(64))).status, 401);
  assert.equal(
    (
      await call(
        '/api/receipts/' + receipt.id + '/whatsapp',
        { to: '+256700000001', consent: true, request_key: randomUUID() },
        token,
      )
    ).status,
    410,
  );
  assert.equal((await call('/api/documents/' + file.id, {}, token, 'DELETE')).status, 200);
  assert.equal((await call('/api/documents/' + file.id, undefined, token)).status, 404);
  assert.equal(
    (await call('/_migration/import', cloudSnapshot(ledger.db), 'nyumba-local-test')).status,
    409,
  );
  await call('/api/logout', {}, token);
  assert.equal((await call('/api/portfolio', undefined, token)).status, 401);
  console.log(
    'Cloud runtime passed: durable import, native sign-in, bulk units, rent rounding, stable replay, English PDF bytes, private document upload/download/delete, auth guards and paid-message disabling.',
  );
} finally {
  ledger.db.close();
}
