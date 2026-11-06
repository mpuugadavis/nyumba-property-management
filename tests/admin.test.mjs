import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, hash } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
import { Administration } from '../backend/admin.mjs';
import { createApp } from '../backend/server.mjs';
test('administrator access requires configured verified identity and a session-bound one-time code', async () => {
  const db = new Ledger();
  const messages = [];
  const accounts = new Accounts(db, { sendMail: async (m) => messages.push(m) });
  const register = async (email) => {
    const r = await accounts.register(
      { name: 'Test', phone: '+256700000001', email, password: 'Long secure test password' },
      email,
    );
    return accounts.session(accounts.cookie(r.token));
  };
  const adminSession = await register('admin@example.test');
  const other = await register('other@example.test');
  const admin = new Administration(db, accounts, { ADMIN_EMAILS: 'admin@example.test' });
  db.run('UPDATE landlords SET email_verified=0 WHERE id=?', adminSession.owner_id);
  assert.equal(admin.status(adminSession).eligible, false);
  db.run('UPDATE landlords SET email_verified=1 WHERE id=?', adminSession.owner_id);
  assert.equal(admin.status(adminSession).eligible, true);
  assert.throws(() => admin.overview(adminSession), /Verify/);
  await assert.rejects(admin.challenge(other, 'other'), /Administrator/);
  await admin.challenge(adminSession, 'admin');
  const code = messages[0].text.match(/\b\d{8}\b/)[0];
  assert.equal(
    db.one('SELECT code_hash FROM admin_verifications').code_hash,
    hash(adminSession.tokenHash + ':' + code),
  );
  assert.throws(() => admin.verify(other, code, 'other'), /Administrator/);
  assert.throws(() => admin.verify(adminSession, '00000000', 'admin'), /incorrect/);
  admin.verify(adminSession, code, 'admin');
  assert.throws(() => admin.verify(adminSession, code, 'admin'), /new administrator code/);
  admin.record(500, 123, true);
  const report = admin.overview(adminSession);
  assert.equal(report.landlords, 1);
  assert.equal(report.metrics.errors, 1);
  assert.equal(report.metrics.failures, 1);
  assert.equal(report.backups.status, 'not_active');
  assert.equal(JSON.stringify(report).includes('password_hash'), false);
  assert.equal(JSON.stringify(report).includes('admin@example'), false);
  db.run('UPDATE admin_verifications SET verified_until=0');
  assert.throws(() => admin.overview(adminSession), /Verify/);
  assert.equal(new Administration(db, accounts, {}).status(adminSession).eligible, true);
  db.db.close();
});
test('admin HTTP routes deny guests and ordinary landlords and enforce session-bound verification', async () => {
  const ledger = new Ledger(),
    mail = [];
  const server = createApp(ledger, null, {
    env: { ADMIN_EMAILS: 'admin@example.test' },
    sendMail: async (m) => mail.push(m),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const call = (path, cookie = '', body) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  try {
    assert.equal((await call('admin/overview')).status, 401);
    assert.equal((await call('admin/sms')).status, 401);
    const register = async (email) => {
      const r = await call('register', '', {
        email,
        name: 'Owner',
        phone: '+256700000001',
        password: 'Long secure HTTP password',
      });
      assert.equal(r.status, 200);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const admin = await register('admin@example.test'),
      other = await register('other@example.test');
    assert.equal((await call('admin/overview', other)).status, 403);
    assert.equal((await call('admin/sms', other)).status, 403);
    assert.equal((await call('admin/challenge', other, {})).status, 403);
    assert.equal((await call('admin/overview', admin)).status, 403);
    assert.equal((await call('admin/sms', admin)).status, 403);
    assert.equal((await call('admin/challenge', admin, {})).status, 200);
    const code = mail.at(-1).text.match(/\b\d{8}\b/)[0];
    const token = server.accounts.createSession(
      ledger.one("SELECT id FROM landlords WHERE email='admin@example.test'").id,
    );
    assert.equal((await call('admin/verify', 'nyumba_session=' + token, { code })).status, 401);
    assert.equal((await call('admin/verify', admin, { code })).status, 200);
    const response = await call('admin/overview', admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).landlords, 1);
    const sms = await call('admin/sms', admin);
    assert.equal(sms.status, 200);
    assert.equal((await sms.json()).automatic_supplier_funding, false);
    await call('logout', admin, {});
    assert.equal((await call('admin/overview', admin)).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ledger.db.close();
  }
});
