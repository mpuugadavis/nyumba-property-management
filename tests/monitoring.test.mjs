import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import {
  privateMonitoringEvent,
  privateMonitoringOptions,
  sentryDsn,
  monitoringOrigin,
} from '../shared/monitoring-policy.mjs';

test('Sentry reports retain stack positions while excluding private application data in every event field', () => {
  const secret = 'private-tenant-email@example.test';
  const clean = privateMonitoringEvent({
    event_id: 'a'.repeat(32),
    timestamp: 123,
    platform: 'javascript',
    message: secret,
    user: { email: secret, ip_address: '1.2.3.4' },
    request: {
      url: 'https://nyumba.example/?token=' + secret,
      headers: { Authorization: secret },
      data: secret,
    },
    breadcrumbs: [{ message: secret }],
    extra: { document: secret },
    contexts: { react: { props: secret } },
    tags: { tenant: secret },
    transaction: secret,
    exception: {
      values: [
        {
          type: secret,
          value: secret,
          mechanism: { data: secret },
          stacktrace: {
            frames: [
              {
                filename: 'https://nyumba.example/assets/index-abc.js?reset=' + secret,
                function: secret,
                vars: { password: secret },
                context_line: secret,
                lineno: 25,
                colno: 4,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
  });
  assert.ok(!JSON.stringify(clean).includes(secret));
  assert.equal(clean.exception.values[0].stacktrace.frames[0].filename, 'index-abc.js');
  assert.equal(clean.exception.values[0].stacktrace.frames[0].lineno, 25);
  assert.equal(clean.user, undefined);
  assert.equal(clean.request, undefined);
  assert.equal(privateMonitoringEvent({ type: 'transaction', transaction: secret }), null);
  assert.equal(privateMonitoringEvent({ message: secret }), null);
});
test('Sentry endpoints are restricted to official ingestion and monitoring is disabled until configured', () => {
  const dsn = 'https://' + 'a'.repeat(32) + '@o123.ingest.de.sentry.io/456';
  assert.equal(sentryDsn(dsn), dsn);
  assert.equal(monitoringOrigin(dsn), 'https://o123.ingest.de.sentry.io');
  for (const invalid of [
    '',
    'http://example.test/123',
    dsn + '?token=secret',
    dsn.replace('sentry.io', 'sentry.io.example.test'),
    dsn.replace('@', ':password@'),
  ])
    assert.equal(sentryDsn(invalid), null);
  assert.equal(privateMonitoringOptions('').enabled, false);
  const options = privateMonitoringOptions(dsn);
  assert.equal(options.enabled, true);
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.replaysOnErrorSampleRate, 0);
  assert.equal(options.sendDefaultPii, false);
  assert.deepEqual(options.dataCollection.httpBodies, []);
  assert.equal(options.beforeSendLog({ body: 'private' }), null);
  assert.equal(options.beforeSendMetric({ value: 1 }), null);
});

test('caught backend failures reach monitoring without reporting normal sign-in failures or changing the safe error response', async () => {
  const db = new Ledger(), captured = [], server = createApp(db, null, { operations: { reportError: e => captured.push(e) } });
  const account = await server.accounts.register({ name: 'Monitoring fixture', email: 'monitoring@example.test', phone: '0700000001', password: 'Synthetic monitoring password' }, 'fixture');
  db.portfolio = () => { throw new TypeError('Private tenant data must not reach the response'); };
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    assert.equal((await fetch(base + '/api/portfolio')).status, 401);
    assert.equal(captured.length, 0);
    const response = await fetch(base + '/api/portfolio', { headers: { Cookie: server.accounts.cookie(account.token) } });
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes('Private tenant data'));
    assert.equal(captured.length, 1);
  } finally { await new Promise(resolve => server.close(resolve)); db.db.close(); }
});
