import { cloudReadiness } from './readiness.mjs';
import { searchHeaders } from '../shared/search-policy.mjs';
import { adsScriptSources, adsNetworkSources } from '../shared/ads-csp.mjs';
import { publicDownloads, apkHeadersFor } from './public-downloads.mjs';
import { mobileUpdateResponse } from './mobile-updates.mjs';
import mobileReleases from './mobile-releases.json';
import { DurableObject } from 'cloudflare:workers';
import { httpServerHandler } from 'cloudflare:node';
import { createHash, timingSafeEqual } from 'node:crypto';
import { connect } from 'cloudflare:sockets';
import { cloudMailer, smtpSession } from './smtp.mjs';
import { Ledger } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import main from '../backend/schema.sql';
import security from '../backend/security-schema.sql';
import integration from '../backend/integration-schema.sql';
import { DurableDatabase, durableDocuments } from './sqlite-adapter.mjs';
import { CloudBackups } from './backups.mjs';
import { privateFiles } from './private-r2.mjs';
import * as Sentry from '@sentry/cloudflare';
import { privateMonitoringOptions, monitoringOrigin } from '../shared/monitoring-policy.mjs';
import { purgeTenantDataForTarget } from './tenant-cleanup.mjs';

const sentryOptions = (env) => ({
  ...privateMonitoringOptions(env.SENTRY_DSN),
  rpcTracePropagationBindings: [],
  integrations: (defaults) => defaults.filter((i) => !['Console', 'ConsoleLogs'].includes(i.name)),
});

const schemas = { main, security, integration };
const administrative = (request, env) => {
  if (!env.MIGRATION_TOKEN) return false;
  const supplied = request.headers.get('authorization') || '';
  return timingSafeEqual(
    createHash('sha256').update(supplied).digest(),
    createHash('sha256')
      .update('Bearer ' + env.MIGRATION_TOKEN)
      .digest(),
  );
};
class NyumbaLedgerBase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.queue = Promise.resolve();
    this.database = new DurableDatabase(ctx.storage);
    this.ledger = new Ledger({ db: this.database, schemas });
    this.files = privateFiles(this.database, env);
    this.backups = new CloudBackups(this.database, ctx.storage, env);
    this.server = createApp(this.ledger, null, {
      production: true,
      origin: env.PUBLIC_ORIGIN || '',
      env,
      wakeSms: async () => {
        const current = await ctx.storage.getAlarm();
        await ctx.storage.setAlarm(Math.min(current || Infinity, Date.now() + 1000));
      },
      // Storage is enabled after migration confirms any existing documents were transferred.
      storage: env.DOCUMENTS_ENABLED === 'true' ? this.files : null,
      sendMail: cloudMailer(connect, env) || false,
      clientIp: (req) => req.headers['x-nyumba-client-ip'] || 'unknown',
      operations: {
        reportError: (error) => Sentry.captureException(error),
        backupStatus: () => this.backups.status(),
        runBackup: () => this.backups.start(true),
        storageStatus: () => ({
          limit_bytes: env.DOCUMENTS_R2 ? 10 * 1000 ** 3 : 1024 ** 3,
          provider: this.files.kind,
        }),
      },
    });
    this.handler = httpServerHandler(this.server);
    if (env.BACKUPS_ENABLED === 'true') ctx.waitUntil(this.scheduledBackup());
  }
  async fetch(request) {
    let release;
    const previous = this.queue;
    this.queue = new Promise((resolve) => (release = resolve));
    await previous;
    try {
      const path = new URL(request.url).pathname;
      // One-time, owner-scoped cleanup requested by the account owner. This preserves properties and units.
      // The cleanup is idempotent and marks itself complete in the Durable Object database.
      if (!this.tenantCleanupDone) {
        await purgeTenantDataForTarget(this.ledger, this.files);
        this.tenantCleanupDone = true;
      }
      if (path === '/_migration/status' && administrative(request, this.env))
        return Response.json({
          landlords: this.ledger.one('SELECT COUNT(*) n FROM landlords').n,
          payments: this.ledger.one('SELECT COUNT(*) n FROM payments').n,
          receipts: this.ledger.one('SELECT COUNT(*) n FROM receipts').n,
          receipt_hash: createHash('sha256')
            .update(JSON.stringify(this.ledger.all('SELECT id,snapshot FROM receipts ORDER BY id')))
            .digest('hex'),
          documents: this.ledger.one(
            "SELECT COUNT(*) n FROM tenant_documents WHERE status='active'",
          ).n,
          files: this.ledger.one('SELECT COUNT(*) n FROM cloud_files').n,
        });
      if (
        path === '/_migration/mail-check' &&
        request.method === 'POST' &&
        administrative(request, this.env)
      ) {
        try {
          await smtpSession(connect, this.env);
          return Response.json({ ok: true, email_sent: false });
        } catch (error) {
          return Response.json(
            {
              ok: false,
              email_sent: false,
              code: error.code || 'unknown',
              responseCode: error.responseCode || null,
            },
            { status: 503 },
          );
        }
      }
      if (
        path === '/_migration/import' &&
        request.method === 'POST' &&
        administrative(request, this.env)
      ) {
        if (
          this.ledger.one('SELECT COUNT(*) n FROM landlords').n ||
          this.ledger.one('SELECT COUNT(*) n FROM payments').n
        )
          return Response.json(
            { error: 'The hosted database already contains accounts. Import refused.' },
            { status: 409 },
          );
        const raw = await request.text();
        if (raw.length > 20 * 1024 * 1024)
          return new Response('Migration too large', { status: 413 });
        const payload = JSON.parse(raw);
        const allowed = new Set(
          this.ledger
            .all(
              "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'cloud_%'",
            )
            .map((r) => r.name),
        );
        const skip = new Set(['sessions', 'account_tokens', 'auth_limits']);
        this.ledger.transaction(() => {
          for (const table of payload.tables) {
            if (!allowed.has(table.name) || skip.has(table.name)) continue;
            const columns = this.ledger.all(`PRAGMA table_info(${table.name})`).map((r) => r.name);
            if (!table.columns.every((c) => columns.includes(c)))
              throw new Error('Migration columns do not match schema');
            const insert = `INSERT INTO ${table.name}(${table.columns.join(',')}) VALUES(${table.columns.map(() => '?').join(',')})`;
            for (const row of table.rows) {
              if (table.name === 'receipt_sequence')
                this.ledger.run(
                  'UPDATE receipt_sequence SET value=? WHERE id=1',
                  row[table.columns.indexOf('value')],
                );
              else if (table.name === 'schema_migrations')
                this.ledger.run(insert.replace('INSERT INTO', 'INSERT OR IGNORE INTO'), ...row);
              else this.ledger.run(insert, ...row);
            }
          }
        });
        await this.ctx.storage.sync();
        return Response.json({
          ok: true,
          payments: this.ledger.one('SELECT COUNT(*) n FROM payments').n,
          receipts: this.ledger.one('SELECT COUNT(*) n FROM receipts').n,
        });
      }
      if (
        path === '/_migration/file' &&
        request.method === 'POST' &&
        administrative(request, this.env)
      ) {
        const raw = await request.text();
        if (raw.length > 8 * 1024 * 1024) return new Response('File too large', { status: 413 });
        const payload = JSON.parse(raw);
        if (
          !this.ledger.one(
            "SELECT id FROM tenant_documents WHERE object_key=? AND status='active'",
            payload.key,
          )
        )
          return new Response('Unknown document', { status: 404 });
        await this.files.put(payload.key, Buffer.from(payload.base64, 'base64'));
        await this.ctx.storage.sync();
        return Response.json({ ok: true });
      }
      if (path.startsWith('/_migration/')) return new Response('Not found', { status: 404 });
      if (!/^https:\/\/[^/]+$/.test(this.env.PUBLIC_ORIGIN || ''))
        return Response.json({ error: 'Hosted service is not configured yet' }, { status: 503 });
      const response = await this.handler.fetch(request, this.env, this.ctx);
      const bytes = await response.arrayBuffer();
      await this.ctx.storage.sync();
      return new Response(bytes, { status: response.status, headers: response.headers });
    } finally {
      release();
    }
  }
  async scheduledBackup() {
    let release;
    const previous = this.queue;
    this.queue = new Promise((r) => (release = r));
    await previous;
    try {
      if (this.files.reconcile)
        try {
          await this.files.reconcile();
        } catch (error) {
          Sentry.captureException(error);
          console.error(JSON.stringify({ event: 'storage.reconciliation_failed' }));
        }
      if (this.env.BACKUPS_ENABLED === 'true') await this.backups.start();
    } catch (error) {
      Sentry.captureException(error);
      const s = this.backups.get('status') || {};
      this.backups.set('status', {
        ...s,
        status: 'failed',
        last_error: 'Unable to start backup. Review storage access and allowance.',
        diagnostic: String(error.code || error.name || 'unknown').replace(/[^a-z0-9_]/gi, ''),
      });
      console.error(JSON.stringify({ event: 'backup.start_failed' }));
    } finally {
      release();
    }
  }
  async alarm() {
    let release;
    const previous = this.queue;
    this.queue = new Promise((r) => (release = r));
    await previous;
    try {
      let smsError = false;
      try {
        await this.server.messaging.tick();
      } catch (error) {
        Sentry.captureException(error);
        smsError = true;
        console.error(JSON.stringify({ event: 'sms.processing_failed' }));
      }
      const previousBackup = this.backups.status();
      await this.backups.tick();
      const backup = this.backups.status();
      if (backup.last_verified && backup.last_verified !== previousBackup.last_verified)
        Sentry.captureCheckIn(
          { monitorSlug: 'nyumba-daily-backup', status: 'ok' },
          {
            schedule: { type: 'crontab', value: '0 22 * * *' },
            timezone: 'Etc/UTC',
            checkinMargin: 45,
            maxRuntime: 45,
            failureIssueThreshold: 1,
            recoveryThreshold: 1,
          },
        );
      else if (backup.status === 'failed' && previousBackup.status !== 'failed')
        Sentry.captureCheckIn({ monitorSlug: 'nyumba-daily-backup', status: 'error' });
      if (this.server.messaging.pending()) {
        const next = await this.ctx.storage.getAlarm();
        await this.ctx.storage.setAlarm(
          Math.min(next || Infinity, Date.now() + (smsError ? 60000 : 1000)),
        );
      }
      await this.ctx.storage.sync();
    } finally {
      release();
    }
  }
  async scheduledSms() {
    let release;
    const previous = this.queue;
    this.queue = new Promise((r) => (release = r));
    await previous;
    try {
      await this.server.messaging.enqueueDay();
      await this.ctx.storage.sync();
    } finally {
      release();
    }
  }
}
export const NyumbaLedger = Sentry.instrumentDurableObjectWithSentry(
  sentryOptions,
  NyumbaLedgerBase,
);
export default Sentry.withSentry(sentryOptions, {
  async scheduled(event, env, ctx) {
    const service = env.LEDGER.get(env.LEDGER.idFromName('nyumba-main'));
    ctx.waitUntil(event.cron === '0 5 * * *' ? service.scheduledSms() : service.scheduledBackup());
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ready') return cloudReadiness(request, env);
    if (url.pathname === '/mobile-updates/manifest')
      return mobileUpdateResponse(request, mobileReleases);
    if (/^\/mobile-updates\/assets\/[a-f0-9]{64}\.[a-z0-9]+$/.test(url.pathname)) {
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('cache-control', 'public, max-age=31536000, immutable');
      if (/\.(hbc|js)$/.test(url.pathname)) headers.set('content-type', 'application/javascript');
      if (url.pathname.endsWith('.png')) headers.set('content-type', 'image/png');
      headers.set('x-content-type-options', 'nosniff');
      return new Response(response.body, { status: response.status, headers });
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_migration/')) {
      const headers = new Headers(request.headers);
      headers.set('x-nyumba-client-ip', request.headers.get('cf-connecting-ip') || 'unknown');
      return env.LEDGER.get(env.LEDGER.idFromName('nyumba-main')).fetch(
        new Request(request, { headers }),
      );
    }
    // Assets cannot expose source, .env files, SQLite files or server scripts.
    if (
      url.pathname !== '/' &&
      !url.pathname.startsWith('/assets/') &&
      ![
        '/favicon.svg',
        '/manifest.webmanifest',
        '/offline-sw.js',
        '/ads.txt',
        '/privacy.html',
        '/privacy',
        '/robots.txt',
        '/sitemap.xml',
      ].includes(url.pathname) &&
      !publicDownloads.has(url.pathname)
    )
      return new Response('Not found', { status: 404 });
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(searchHeaders(url))) headers.set(name, value);
    if (url.pathname === '/sitemap.xml')
      headers.set('Content-Type', 'application/xml; charset=utf-8');
    if (url.pathname === '/ads.txt') headers.set('Content-Type', 'text/plain; charset=utf-8');
    if (url.pathname === '/offline-sw.js') {
      headers.set('Content-Type', 'text/javascript');
      headers.set('Cache-Control', 'no-store');
      headers.set('Service-Worker-Allowed', '/');
    }
    const downloadHeaders = apkHeadersFor(url.pathname);
    if (downloadHeaders && response.ok)
      for (const [name, value] of Object.entries(downloadHeaders)) headers.set(name, value);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Frame-Options', 'DENY');
    headers.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'" +
        adsScriptSources +
        "; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:" +
        adsNetworkSources +
        '; frame-src' +
        adsNetworkSources +
        "; connect-src 'self'" +
        adsNetworkSources +
        (monitoringOrigin(env.SENTRY_BROWSER_DSN)
          ? ' ' + monitoringOrigin(env.SENTRY_BROWSER_DSN)
          : '') +
        "; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    return new Response(response.body, { status: response.status, headers });
  },
});
