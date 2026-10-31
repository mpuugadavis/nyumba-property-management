import test from 'node:test';
import assert from 'node:assert/strict';
import { smtpSession } from '../cloud/smtp.mjs';
const env = {
  SMTP_HOST: 'smtp.example.test',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'test-login',
  SMTP_PASSWORD: 'test-secret',
  MAIL_FROM: 'sender@example.test',
  PUBLIC_ORIGIN: 'https://nyumba.example.test',
};
function server(options = {}) {
  const commands = [];
  let step = 0;
  function socket(tls, initial) {
    let control,
      closed = false;
    const send = (value) => control.enqueue(new TextEncoder().encode(value + '\r\n'));
    const readable = new ReadableStream({
      start(c) {
        control = c;
        if (initial) send('220 example.test ready');
      },
    });
    return {
      opened: Promise.resolve({}),
      closed: Promise.resolve(),
      readable,
      writable: new WritableStream({
        write(bytes) {
          const line = new TextDecoder().decode(bytes).replace(/\r\n$/, '');
          commands.push({ tls, line });
          if (line.startsWith('EHLO')) send('250-example.test\r\n250-STARTTLS\r\n250 AUTH LOGIN');
          else if (line === 'STARTTLS')
            send(options.rejectTls ? '454 TLS unavailable' : '220 Ready for TLS');
          else if (line === 'AUTH LOGIN') {
            assert.equal(tls, true, 'Never authenticate before TLS');
            send('334 VXNlcm5hbWU6');
            step = 1;
          } else if (step === 1) {
            send('334 UGFzc3dvcmQ6');
            step = 2;
          } else if (step === 2) {
            send('235 authenticated');
            step = 3;
          } else if (line.startsWith('MAIL FROM:')) send('250 sender accepted');
          else if (line.startsWith('RCPT TO:')) send('250 recipient accepted');
          else if (line === 'DATA') send('354 enter message');
          else if (line.endsWith('\r\n.')) send(options.rejectData ? '451 rejected' : '250 queued');
          else if (line === 'QUIT') send('221 bye');
          else throw new Error('Unexpected SMTP command');
        },
      }),
      startTls() {
        return socket(true, false);
      },
      async close() {
        if (!closed) {
          closed = true;
          control.close();
        }
      },
    };
  }
  return {
    commands,
    connect: (_address, options) => socket(options.secureTransport === 'on', true),
  };
}
test('cloud SMTP verifies credentials only after mandatory STARTTLS without sending email', async () => {
  const fake = server();
  const result = await smtpSession(fake.connect, env);
  assert.equal(result.ok, true);
  assert.equal(result.email_sent, false);
  assert.equal(
    fake.commands.some((c) => c.line.startsWith('MAIL FROM')),
    false,
  );
  assert.equal(
    fake.commands.find((c) => c.line === Buffer.from(env.SMTP_PASSWORD).toString('base64')).tls,
    true,
  );
});
test('cloud SMTP refuses plaintext fallback and never exposes credentials when TLS fails', async () => {
  const fake = server({ rejectTls: true });
  await assert.rejects(smtpSession(fake.connect, env), /rejected/);
  assert.equal(
    fake.commands.some((c) => c.line === 'AUTH LOGIN'),
    false,
  );
});
test('cloud SMTP submits account text with encoded headers and handles provider rejection', async () => {
  const fake = server();
  const result = await smtpSession(fake.connect, env, {
    to: 'tenant@example.test',
    subject: 'Reset your Nyumba password',
    text: 'Link https://nyumba.example.test/?reset_token=synthetic',
  });
  assert.equal(result.email_sent, true);
  const data = fake.commands.find((c) => c.line.startsWith('From:')).line;
  assert.ok(data.includes('Content-Transfer-Encoding: base64'));
  assert.ok(data.includes('Subject: =?UTF-8?B?'));
  const denied = server({ rejectData: true });
  await assert.rejects(
    smtpSession(denied.connect, env, {
      to: 'tenant@example.test',
      subject: 'Reset',
      text: 'synthetic',
    }),
    /rejected/,
  );
});
