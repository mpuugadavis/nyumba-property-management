import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../backend/ledger.mjs';
import { Accounts } from '../backend/auth.mjs';
test('recovery codes expire, replacement invalidates earlier code, and guesses are limited', async () => {
  const ledger = new Ledger();
  const mail = [];
  const accounts = new Accounts(ledger, {
    sendMail: async (m) => mail.push(m),
    origin: 'https://nyumba.example',
  });
  try {
    await accounts.register(
      {
        name: 'Recovery Test',
        phone: '+256700000000',
        email: 'recovery@example.test',
        password: 'A secure recovery passphrase',
      },
      'test',
    );
    const owner = ledger.one('SELECT id FROM landlords WHERE email=?', 'recovery@example.test');
    await accounts.requestRecovery({ email: 'recovery@example.test' }, 'test');
    const first = ledger.one(
      "SELECT token_hash FROM account_tokens WHERE purpose='reset'",
    ).token_hash;
    await accounts.requestRecovery({ email: 'recovery@example.test' }, 'test');
    assert.equal(
      ledger.one('SELECT token_hash FROM account_tokens WHERE token_hash=?', first),
      undefined,
    );
    const code = mail.at(-1).text.match(/code is: ([0-9]{8})/)[1];
    ledger.run("UPDATE account_tokens SET expires_at=0 WHERE purpose='reset'");
    await assert.rejects(
      () =>
        accounts.resetPassword(
          { email: 'recovery@example.test', code, new_password: 'A new secure passphrase' },
          'expired',
        ),
      /invalid or expired/,
    );
    for (let i = 0; i < 15; i++)
      await assert.rejects(
        () =>
          accounts.resetPassword(
            {
              email: 'recovery@example.test',
              code: '00000000',
              new_password: 'A new secure passphrase',
            },
            'guess',
          ),
        /invalid or expired|Too many/,
      );
    await assert.rejects(
      () =>
        accounts.resetPassword(
          {
            email: 'recovery@example.test',
            code: '00000000',
            new_password: 'A new secure passphrase',
          },
          'guess',
        ),
      (e) => e.status === 429,
    );
  } finally {
    ledger.db.close();
  }
});
