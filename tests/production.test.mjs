import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { Ledger, today } from '../backend/ledger.mjs';
import { createApp, productionAssets } from '../backend/server.mjs';
import { Accounts } from '../backend/auth.mjs';
import { createBackup, restoreBackup, verifyDatabase } from '../backend/backup.mjs';
import { receiptPdf } from '../backend/pdf.mjs';

async function localServer(ledger, options = {}, frontend) {
  const server = createApp(ledger, frontend, options);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (
    path,
    body,
    cookie = '',
    method = body === undefined ? 'GET' : 'POST',
    headers = {},
  ) =>
    fetch(base + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { server, base, call, close: () => new Promise((done) => server.close(done)) };
}

test('production identity supports real verification/recovery flow, Secure cookie and session revocation', async () => {
  const ledger = new Ledger();
  const mail = [];
  const app = await localServer(ledger, {
    production: true,
    origin: 'https://nyumba.example',
    sendMail: async (message) => mail.push(message),
  });
  const account = {
    name: 'Test Owner',
    phone: '+256700000000',
    email: 'owner@example.test',
    password: 'A secure initial passphrase',
  };
  try {
    const registration = await app.call('register', account);
    assert.equal(registration.status, 200);
    assert.equal((await registration.json()).verification_required, true);
    assert.equal(registration.headers.get('set-cookie'), null);
    assert.equal((await app.call('login', account)).status, 403);
    const verifyToken = mail[0].text.match(/verify_token=([a-f0-9]+)/)[1];
    assert.equal((await app.call('verify-email', { token: verifyToken })).status, 200);
    assert.equal((await app.call('verify-email', { token: verifyToken })).status, 400);
    const login = await app.call('login', account);
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie'), /; Secure/);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const profile = await app.call(
      'profile',
      { name: 'Updated Owner', phone: '+256700000001' },
      cookie,
      'PUT',
      { Origin: 'https://nyumba.example' },
    );
    assert.equal(profile.status, 200);
    assert.equal((await profile.json()).name, 'Updated Owner');
    assert.equal(
      (
        await app.call('profile', { name: 'Bad', phone: 'bad' }, cookie, 'PUT', {
          Origin: 'https://other.example',
        })
      ).status,
      403,
    );
    const unknown = await app.call('recovery/request', { email: 'unknown@example.test' });
    const known = await app.call('recovery/request', { email: account.email });
    assert.deepEqual(await known.json(), await unknown.json());
    const resetToken = mail.at(-1).text.match(/reset_token=([0-9]+)/)[1];
    assert.match(resetToken, /^[0-9]{8}$/);
    assert.equal(
      (
        await app.call('recovery/reset', {
          email: 'wrong@example.test',
          code: resetToken,
          new_password: 'A different secure passphrase',
        })
      ).status,
      400,
    );
    const newPassword = 'A different secure passphrase';
    assert.equal(
      (
        await app.call('recovery/reset', {
          email: account.email,
          code: resetToken,
          new_password: newPassword,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await app.call('recovery/reset', {
          email: account.email,
          code: resetToken,
          new_password: newPassword,
        })
      ).status,
      400,
    );
    assert.equal((await app.call('portfolio', undefined, cookie)).status, 401);
    assert.equal((await app.call('login', account)).status, 401);
    const secondLogin = await app.call('login', { email: account.email, password: newPassword });
    const cookie2 = secondLogin.headers.get('set-cookie').split(';')[0];
    assert.equal(
      (
        await app.call(
          'password',
          { current_password: newPassword, new_password: 'Third secure passphrase now' },
          cookie2,
        )
      ).status,
      200,
    );
    assert.equal((await app.call('portfolio', undefined, cookie2)).status, 401);
  } finally {
    await app.close();
    ledger.db.close();
  }
});

test('unconfigured recovery is explicit; rate limits survive service object recreation', async () => {
  const ledger = new Ledger();
  const app = await localServer(ledger);
  try {
    assert.equal((await (await app.call('config')).json()).recovery_available, false);
    assert.equal((await app.call('recovery/request', { email: 'owner@example.test' })).status, 503);
    const first = new Accounts(ledger);
    for (let index = 0; index < 15; index++) first.limit('test', 'same-ip', 'same@example.test');
    const recreated = new Accounts(ledger);
    assert.throws(
      () => recreated.limit('test', 'same-ip', 'same@example.test'),
      /Too many attempts/,
    );
  } finally {
    await app.close();
    ledger.db.close();
  }
});

test('production asset server serves only built public assets and health works without identity', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nyumba-static-test-'));
  const ledger = new Ledger();
  await mkdir(join(directory, 'assets'));
  await writeFile(join(directory, 'index.html'), '<!doctype html><title>Nyumba built</title>');
  await writeFile(join(directory, 'assets', 'app.js'), 'console.log("Nyumba");');
  const app = await localServer(ledger, {}, productionAssets(directory));
  try {
    assert.equal((await fetch(app.base)).status, 200);
    assert.equal((await fetch(app.base + '/assets/app.js')).status, 200);
    for (const path of [
      '/package.json',
      '/src/main.tsx',
      '/data/nyumba.sqlite',
      '/%2564ata/nyumba.sqlite',
      '/@fs/C:/data/nyumba.sqlite',
    ]) {
      assert.equal((await fetch(app.base + path)).status, 404, path);
    }
    assert.equal((await (await app.call('health')).json()).status, 'ok');
  } finally {
    await app.close();
    ledger.db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

function fixture(ledger) {
  const owner = 'backup-owner';
  ledger.run(
    'INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)',
    owner,
    'backup@example.test',
    'Backup Owner',
    'test',
    'unused',
    new Date().toISOString(),
  );
  const property = ledger.create(owner, 'properties', {
    name: 'Backup Court',
    address: 'Test Road',
    district: 'Test',
  }).id;
  const unit = ledger.create(owner, 'units', {
    property_id: property,
    number: 'A1',
    rent: 300000,
  }).id;
  const tenant = ledger.create(owner, 'tenants', { name: 'Backup Tenant', phone: 'test' }).id;
  const tenancy = ledger.create(owner, 'tenancies', {
    tenant_id: tenant,
    unit_id: unit,
    start_date: today(),
    rent: 300000,
    frequency: 1,
  }).id;
  return ledger.pay(owner, {
    tenancy_id: tenancy,
    amount: 300000,
    payment_date: today(),
    request_key: 'backup-record',
  });
}

test('encrypted online backup restores immutable receipts and refuses wrong keys or overwrite', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nyumba-backup-test-'));
  const ledger = new Ledger(join(directory, 'source.sqlite'));
  const receipt = fixture(ledger);
  const encryption = randomBytes(32);
  const path = join(directory, 'backup.nyb');
  const restored = join(directory, 'restored.sqlite');
  try {
    const snapshot = await createBackup(ledger.db, path, encryption);
    assert.equal(snapshot.receipts, 1);
    assert.equal((await readFile(path)).includes(Buffer.from('Backup Tenant')), false);
    await assert.rejects(() => restoreBackup(path, restored, randomBytes(32)));
    await restoreBackup(path, restored, encryption);
    assert.equal(verifyDatabase(restored).payments, 1);
    const recovered = new Ledger(restored);
    assert.equal(recovered.receipt('backup-owner', receipt.id).number, receipt.number);
    assert.equal(recovered.portfolio('backup-owner').summary.cash, 300000);
    recovered.db.close();
    await assert.rejects(() => restoreBackup(path, restored, encryption), /already exists/);
  } finally {
    ledger.db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

function pdfText(bytes) {
  const source = bytes.toString('latin1');
  let text = '';
  for (const match of source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let stream;
    try {
      stream = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const hex of stream.matchAll(/<([a-f0-9]+)>/gi))
      text += Buffer.from(hex[1], 'hex').toString('latin1');
  }
  return text.replace(/\s+/g, ' ');
}

test('real A4 and thermal PDFs include receipt facts and blank signature/date labels', async () => {
  const ledger = new Ledger();
  const receipt = fixture(ledger);
  try {
    for (const paper of ['A4', '58mm', '80mm']) {
      const bytes = await receiptPdf(receipt, paper);
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
      assert.ok(bytes.length > 1000);
      const text = pdfText(bytes);
      assert.match(text, /Backup Tenant/);
      assert.match(text, /Cash received from/);
      assert.match(text, /Amount in words/);
      assert.match(text, /Coverage end date/);
      assert.match(text, /300,000/);
      assert.match(text, /Balance for this rental period\s*Nil/);
      assert.match(text, /Landlord's signature/);
      assert.match(text, /Signing date:/);
    }
  } finally {
    ledger.db.close();
  }
});
