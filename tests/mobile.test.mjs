import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';

test('native mobile sessions authenticate, isolate owners, revoke and keep browser origin guards', async () => {
  const ledger = new Ledger();
  const server = createApp(ledger);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, token, headers = {}) =>
    fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    const response = await call('mobile/register', {
      name: 'Mobile Owner',
      email: 'mobile@example.test',
      phone: '+256700000000',
      password: 'Mobile secure passphrase 123',
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    const first = await response.json();
    assert.match(first.token, /^[a-f0-9]{64}$/);
    assert.equal((await call('me', undefined, first.token)).status, 200);
    const property = await call(
      'properties',
      { name: 'Mobile Court', address: 'Test Lane', district: 'Wakiso' },
      first.token,
    );
    assert.equal(property.status, 201);
    const other = await (
      await call('mobile/register', {
        name: 'Other',
        email: 'other-mobile@example.test',
        phone: '+256700000001',
        password: 'Other mobile passphrase 123',
      })
    ).json();
    assert.equal(
      (await (await call('portfolio', undefined, other.token)).json()).properties.length,
      0,
    );
    const bad = await call('me', undefined, null, {
      Authorization: 'Bearer invalid',
      Cookie: 'nyumba_session=' + first.token,
    });
    assert.equal(bad.status, 401);
    assert.equal(
      (
        await call(
          'mobile/login',
          { email: 'mobile@example.test', password: 'Mobile secure passphrase 123' },
          null,
          { Origin: 'https://attacker.example' },
        )
      ).status,
      403,
    );
    await call('logout', {}, first.token);
    assert.equal((await call('me', undefined, first.token)).status, 401);
    const login = await (
      await call('mobile/login', {
        email: 'mobile@example.test',
        password: 'Mobile secure passphrase 123',
      })
    ).json();
    assert.equal(login.profile.id, first.profile.id);
    assert.equal(
      (await (await call('portfolio', undefined, login.token)).json()).properties.length,
      1,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    ledger.db.close();
  }
});
