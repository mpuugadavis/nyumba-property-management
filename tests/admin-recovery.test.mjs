import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { Administration } from '../backend/admin.mjs';
test('offline recovery codes work once with a password and admin identity survives verified email change', async () => {
  const ledger = new Ledger(),
    mail = [],
    password = 'Administrator recovery test password';
  const server = createApp(ledger, null, {
      env: { ADMIN_EMAILS: 'owner@example.test' },
      sendMail: async (m) => mail.push(m),
    }),
    a = server.accounts;
  const original = await a.register(
    { email: 'owner@example.test', name: 'Admin', phone: '+256700000001', password },
    'one',
  );
  const other = await a.register(
    { email: 'other@example.test', name: 'Other', phone: '+256700000002', password },
    'two',
  );
  const admin = new Administration(ledger, a, { ADMIN_EMAILS: 'owner@example.test' }),
    session = a.session(a.cookie(original.token));
  await admin.challenge(session, 'one');
  admin.verify(session, mail.at(-1).text.match(/\b\d{8}\b/)[0], 'one');
  const { codes } = await admin.recoveryCodes(session, { password }, 'one');
  assert.equal(codes.length, 8);
  assert.equal(
    JSON.stringify(ledger.all('SELECT * FROM admin_recovery_codes')).includes(codes[0]),
    false,
  );
  ledger.run('UPDATE admin_verifications SET verified_until=0');
  await assert.rejects(
    admin.useRecovery(session, { password: 'incorrect', code: codes[0] }, 'one'),
    /incorrect/,
  );
  await admin.useRecovery(session, { password, code: codes[0] }, 'one');
  assert.equal(admin.status(session).verified, true);
  await assert.rejects(
    admin.useRecovery(session, { password, code: codes[0] }, 'one'),
    /incorrect/,
  );
  await assert.rejects(
    admin.useRecovery(a.session(a.cookie(other.token)), { password, code: codes[1] }, 'two'),
    /Administrator/,
  );
  await admin.requestEmailChange(session, { password, email: 'new@example.test' }, 'one');
  assert.equal(a.publicProfile(session.owner_id).email, 'owner@example.test');
  await admin.confirmEmailChange(
    session,
    { password, code: mail.at(-1).text.match(/\b\d{8}\b/)[0] },
    'one',
  );
  assert.equal(a.session(a.cookie(original.token)), null);
  assert.equal(a.publicProfile(session.owner_id).email, 'new@example.test');
  assert.equal(admin.eligible(session.owner_id), true);
  const oldEmail = await a.register(
    { email: 'owner@example.test', name: 'Unrelated', phone: '+256700000003', password },
    'three',
  );
  assert.equal(admin.eligible(oldEmail.profile.id), false);
  ledger.db.close();
});
test('administrator identity has no access to landlord workspace APIs', async () => {
  const ledger = new Ledger();
  const server = createApp(ledger, null, { env: { ADMIN_EMAILS: 'owner@example.test' } });
  const r = await server.accounts.register(
    {
      email: 'owner@example.test',
      name: 'Admin',
      phone: '+256700000001',
      password: 'Administrator workspace test password',
    },
    'one',
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { Cookie: server.accounts.cookie(r.token), 'Content-Type': 'application/json' };
  try {
    for (const [path, method] of [
      ['portfolio', 'GET'],
      ['properties', 'POST'],
      ['tenants/test/archive', 'POST'],
      ['account/export', 'GET'],
      ['profile', 'PUT'],
    ]) {
      const result = await fetch(base + '/api/' + path, {
        method,
        headers,
        ...(method === 'GET' ? {} : { body: '{}' }),
      });
      assert.equal(result.status, 403, path);
    }
    const me = await (await fetch(base + '/api/me', { headers })).json();
    assert.equal(me.is_admin, true);
    assert.equal((await fetch(base + '/api/admin/status', { headers })).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ledger.db.close();
  }
});
