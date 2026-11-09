import test from 'node:test';
import assert from 'node:assert/strict';
import { configuredSms, rentReminder, smsSegments } from '../backend/sms.mjs';

test('personalized reminders retain names and count GSM and Unicode segments correctly', () => {
  assert.match(
    rentReminder('Mukasa Davis', 60000),
    /^Hello Mukasa Davis, UGX 60,000 rent is due\./,
  );
  for (const name of ['A'.repeat(500), 'José\n<script>🙂</script>', '', '山田']) {
    const body = rentReminder(name, Number.MAX_SAFE_INTEGER);
    assert.ok(smsSegments(body) <= 2);
    assert.match(body, /^[A-Za-z0-9 .,;:!?()'"+\/-]+$/);
  }
  assert.equal(smsSegments('a'.repeat(160)), 1);
  assert.equal(smsSegments('a'.repeat(161)), 2);
  assert.equal(smsSegments('^'.repeat(81)), 2);
  assert.equal(smsSegments('🙂'.repeat(35)), 1);
  assert.equal(smsSegments('🙂'.repeat(36)), 2);
});

const env = {
  SMS_ENABLED: 'true',
  SMS_PROVIDER: 'egosms',
  EGOSMS_ENVIRONMENT: 'live',
  EGOSMS_API_USERNAME: 'fixture-user',
  EGOSMS_API_PASSWORD: 'fixture-secret',
  EGOSMS_SENDER_ID: 'EgoSMS',
};
const message = {
  to: '+256700000001',
  text: 'Rent reminder: UGX 60,000 is due.',
  idempotencyKey: 'fixture',
};

test('EgoSMS wallet inquiry authenticates without sending SMS and redacts failed responses', async () => {
  const sms = configuredSms(env, {
    fetcher: async (url, options) => {
      assert.equal(url, 'https://comms.egosms.co/api/v1/json/');
      assert.equal(options.redirect, 'manual');
      assert.deepEqual(JSON.parse(options.body), {
        method: 'Balance',
        userdata: { username: 'fixture-user', password: 'fixture-secret' },
      });
      return Response.json({ Status: 'OK', Balance: 2700.5 });
    },
  });
  const result = await sms.balance();
  assert.equal(result.status, 'ok');
  assert.equal(result.balance, 2700.5);
  for (const reply of [
    { Status: 'Failed', Message: 'fixture-secret' },
    { Status: 'OK', Balance: -1 },
    { Status: 'OK', Balance: '2700' },
  ]) {
    const failing = configuredSms(env, { fetcher: async () => Response.json(reply) });
    const value = await failing.balance();
    assert.notEqual(value.status, 'ok');
    assert.equal(JSON.stringify(value).includes('fixture-secret'), false);
  }
});

test('EgoSMS stays disabled with missing credentials or invalid configuration', () => {
  for (const patch of [
    { SMS_ENABLED: 'false' },
    { SMS_PROVIDER: 'other' },
    { EGOSMS_API_PASSWORD: '' },
    { EGOSMS_API_USERNAME: '' },
    { EGOSMS_SENDER_ID: '' },
    { EGOSMS_SENDER_ID: 'LongSenderName' },
    { EGOSMS_ENVIRONMENT: 'https://attacker.example' },
  ])
    assert.equal(configuredSms({ ...env, ...patch }), null);
});

test('EgoSMS sends the documented single-recipient payload and stores acceptance reference', async () => {
  let calls = 0;
  const sms = configuredSms(env, {
    fetcher: async (url, options) => {
      calls++;
      assert.equal(url, 'https://comms.egosms.co/api/v1/json/');
      assert.equal(options.redirect, 'manual');
      assert.deepEqual(JSON.parse(options.body), {
        method: 'SendSms',
        userdata: { username: 'fixture-user', password: 'fixture-secret' },
        msgdata: [
          { number: '256700000001', message: message.text, senderid: 'EgoSMS', priority: 1 },
        ],
      });
      return Response.json({ Status: 'OK', Cost: 35, MsgFollowUpUniqueCode: 'tracking-123' });
    },
  });
  assert.deepEqual(await sms.send(message), { status: 'sent', id: 'tracking-123', cost: 35 });
  assert.equal(calls, 1);
});

test('EgoSMS distinguishes explicit rejection from ambiguous outcomes without retries or raw errors', async () => {
  for (const [reply, status] of [
    [
      () =>
        new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/' } }),
      'unknown',
    ],
    [
      () =>
        Response.json(
          { Status: 'Failed', Message: 'Wrong Username or Password.' },
          { status: 400 },
        ),
      'failed',
    ],
    [() => Response.json({ Status: 'Failed', Message: 'Sensitive provider detail' }), 'failed'],
    [() => Response.json({ Status: 'OK' }), 'unknown'],
    [() => new Response('bad gateway', { status: 502 }), 'unknown'],
    [() => new Response('not json'), 'unknown'],
    [() => new Response('x'.repeat(17000)), 'unknown'],
    [
      () => {
        throw new Error('secret in transport failure');
      },
      'unknown',
    ],
  ]) {
    let calls = 0;
    const sms = configuredSms(env, {
      fetcher: async () => {
        calls++;
        return reply();
      },
    });
    assert.deepEqual(await sms.send(message), { status });
    assert.equal(calls, 1);
  }
});

test('EgoSMS validates local single-segment messages before contacting provider', async () => {
  const sms = configuredSms(env, {
    fetcher: async () => {
      assert.fail('must not send');
    },
  });
  for (const patch of [{ to: '+254700000001' }, { text: '' }, { text: 'x'.repeat(1601) }])
    assert.deepEqual(await sms.send({ ...message, ...patch }), { status: 'failed' });
});

test('EgoSMS aborts timeout once and uses only the fixed sandbox endpoint when selected', async () => {
  let calls = 0;
  const sms = configuredSms(
    { ...env, EGOSMS_ENVIRONMENT: 'sandbox' },
    {
      timeoutMs: 5,
      fetcher: async (url, { signal }) => {
        calls++;
        assert.equal(url, 'https://comms-test.pahappa.net/api/v1/json/');
        return new Promise((resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
        );
      },
    },
  );
  assert.deepEqual(await sms.send(message), { status: 'unknown' });
  assert.equal(calls, 1);
});
