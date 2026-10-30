import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';

test('real HTTP registration, authentication, ownership, session revocation and CSRF guards', async () => {
  const ledger = new Ledger();
  const server = createApp(ledger);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, cookie = '', headers = {}) =>
    fetch(base + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    assert.equal((await call('portfolio')).status, 401);
    for (const path of [
      '/data/nyumba.sqlite',
      '/data/nyumba.sqlite-wal',
      '/data%2Fnyumba.sqlite',
      '/@fs/C:/example/data/nyumba.sqlite',
      '/backend/server.mjs',
      '/.env',
    ]) {
      assert.equal((await fetch(base + path)).status, 404, `Private path must be denied: ${path}`);
    }
    const signup = await call('register', {
      name: 'Test Landlord',
      phone: '+256700000000',
      email: 'owner@example.test',
      password: 'A secure local test passphrase',
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const cookie = signup.headers.get('set-cookie').split(';')[0];
    assert.ok(signup.headers.get('set-cookie').includes('HttpOnly'));
    assert.equal((await call('portfolio', undefined, cookie)).status, 200);
    const property = await call(
      'properties',
      { name: 'HTTP Court', address: 'Test Road', district: 'Kampala' },
      cookie,
    );
    assert.equal(property.status, 201);
    const second = await call('register', {
      name: 'Second Owner',
      phone: '+256700000002',
      email: 'second@example.test',
      password: 'Another secure test passphrase',
    });
    const cookie2 = second.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await call('portfolio', undefined, cookie2)).json()).properties.length, 0);
    assert.equal(
      (
        await call(
          'units',
          { property_id: (await property.json()).id, number: '1', rent: 100 },
          cookie2,
        )
      ).status,
      404,
    );
    assert.equal(
      (await call('properties', { name: 'Bad' }, cookie, { Origin: 'https://attacker.example' }))
        .status,
      403,
    );
    const tenantA = await (
      await call('tenants', { name: 'Alex Tenant', phone: '+256700000003' }, cookie)
    ).json();
    await call('tenants', { name: 'Alex Tenant', phone: '+256700000004' }, cookie);
    const propertyA = (await (await call('portfolio', undefined, cookie)).json()).properties[0];
    const unitA = await (
      await call('units', { property_id: propertyA.id, number: 'A1', rent: 300000 }, cookie)
    ).json();
    const start = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kampala',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const rental = await (
      await call(
        'tenancies',
        { tenant_id: tenantA.id, unit_id: unitA.id, start_date: start, rent: 300000, frequency: 1 },
        cookie,
      )
    ).json();
    const matches = await (await call('tenants/search?q=alex', undefined, cookie)).json();
    assert.equal(matches.tenants.length, 2);
    assert.equal(matches.tenants.find((t) => t.id === tenantA.id).rentals[0].unit, 'A1');
    assert.equal(
      matches.tenants.find((t) => t.id === tenantA.id).rentals[0].property,
      'HTTP Court',
    );
    assert.equal(
      (await (await call('tenants/search?q=alex', undefined, cookie2)).json()).tenants.length,
      0,
    );
    assert.equal(
      (await (await call('tenants/search?q=%25', undefined, cookie)).json()).tenants.length,
      0,
    );
    assert.equal(
      (await (await call('tenants/search?q=Unknown', undefined, cookie)).json()).tenants.length,
      0,
    );
    assert.equal(
      (
        await call(
          'payments/preview',
          { tenant_id: 'wrong-tenant', tenancy_id: rental.id, amount: 1, payment_date: start },
          cookie,
        )
      ).status,
      400,
    );
    const record = await (
      await call(
        'payments',
        {
          tenant_id: tenantA.id,
          tenancy_id: rental.id,
          amount: 1,
          payment_date: start,
          request_key: 'name-search-test',
        },
        cookie,
      )
    ).json();
    assert.equal(record.tenant_name, 'Alex Tenant');
    const nextLookup = await (await call('tenants/search?q=alex', undefined, cookie)).json();
    const nextRental = nextLookup.tenants.find((t) => t.id === tenantA.id).rentals[0];
    assert.equal(nextRental.previous_period_end, record.period_end);
    assert.equal(nextRental.suggested_period_start, record.period_end);
    assert.equal(
      (await call(`payments/${record.payment_id}/reverse`, { reason: 'Not supported' }, cookie))
        .status,
      404,
    );
    assert.equal((await (await call('portfolio', undefined, cookie)).json()).summary.cash, 1);
    const login = await call('login', {
      email: 'owner@example.test',
      password: 'A secure local test passphrase',
    });
    assert.equal(login.status, 200);
    assert.equal(
      (await call('login', { email: 'owner@example.test', password: 'wrong' })).status,
      401,
    );
    assert.equal((await call('logout', {}, cookie)).status, 200);
    assert.equal((await call('portfolio', undefined, cookie)).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ledger.db.close();
  }
});
