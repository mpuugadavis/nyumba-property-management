import http from 'node:http';
import { searchHeaders } from '../shared/search-policy.mjs';
import { adsScriptSources, adsNetworkSources } from '../shared/ads-csp.mjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join, resolve, sep } from 'node:path';
import { isIP } from 'node:net';
import { Ledger, today } from './ledger.mjs';
import { Accounts, passwordHash, configuredMailer } from './auth.mjs';
import { Administration } from './admin.mjs';
import { TenantLifecycle } from './tenant-lifecycle.mjs';
import { dateSuggestions } from './date-suggestions.mjs';
import { BusinessRecords } from './business.mjs';
import { TenantPortal } from './tenant-portal.mjs';
import { Subscriptions } from './subscriptions.mjs';
import { OfflineRecords } from './offline.mjs';
import { Billing } from './billing.mjs';
import { configuredSms } from './sms.mjs';
import { smsOperations } from './sms-operations.mjs';
import { Messaging } from './messaging.mjs';
import { adminStorage } from './storage-policy.mjs';
import { sentryDsn } from '../shared/monitoring-policy.mjs';
import { getPlans, billingConfig } from './plan-policy.mjs';
import { WhatsAppReceipts } from './integrations.mjs';
import { TenantDocuments, r2Storage } from './documents.mjs';
import { receiptPdf, reportPdf, printerTestPdf, purchaseReceiptPdf } from './pdf.mjs';
import { publicDownloads, apkHeadersFor } from '../cloud/public-downloads.mjs';
import { backupKey, createBackup, pruneBackups } from './backup.mjs';

export { passwordHash };
const root = (import.meta.url || '').startsWith('file:')
  ? fileURLToPath(new URL('../', import.meta.url))
  : '/bundle/';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const csvCell = (value) => {
  let cell = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replaceAll('"', '""')}"`;
};

export function productionAssets(directory = join(root, 'dist')) {
  const base = resolve(directory);
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.webmanifest': 'application/manifest+json',
    '.json': 'application/json',
    '.ttf': 'font/ttf',
  };
  return (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405);
      return res.end();
    }
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path === '/privacy') path = '/privacy.html';
    } catch {
      res.writeHead(400);
      return res.end();
    }
    if (
      path !== '/' &&
      !path.startsWith('/assets/') &&
      ![
        '/favicon.svg',
        '/manifest.webmanifest',
        '/offline-sw.js',
        '/ads.txt',
        '/privacy.html',
        '/robots.txt',
        '/sitemap.xml',
      ].includes(path) &&
      !publicDownloads.has(path)
    ) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const target = resolve(base, `.${path === '/' ? '/index.html' : path}`);
    if (!target.startsWith(base + sep) || !existsSync(target) || !statSync(target).isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.setHeader('Content-Type', mime[extname(target)] || 'application/octet-stream');
    for (const [name, value] of Object.entries(searchHeaders(new URL(req.url, 'http://localhost'))))
      res.setHeader(name, value);
    res.setHeader(
      'Cache-Control',
      path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-store',
    );
    const downloadHeaders = apkHeadersFor(path);
    if (downloadHeaders)
      for (const [name, value] of Object.entries(downloadHeaders)) res.setHeader(name, value);
    if (path === '/offline-sw.js') res.setHeader('Service-Worker-Allowed', '/');
    res.writeHead(200);
    res.end(req.method === 'HEAD' ? undefined : readFileSync(target));
  };
}

function ownerExport(ledger, owner) {
  const output = {
    version: 1,
    product: 'Nyumba',
    exported_at: new Date().toISOString(),
    profile: ledger.one('SELECT id,email,name,phone FROM landlords WHERE id=?', owner),
    records: {},
  };
  // New authentication tables must never silently become part of a business export.
  const allowed = new Set([
    'properties',
    'units',
    'tenants',
    'tenancies',
    'charges',
    'payments',
    'allocations',
    'reversals',
    'receipts',
    'audit_log',
    'rent_rates',
    'charge_voids',
    'billing_state',
    'notifications',
    'record_notes',
    'payment_corrections',
    'financial_reconciliations',
    'reconciliation_issues',
    'estate_profiles',
    'deposit_events',
    'deposit_deletions',
    'import_deletions',
    'opening_balances',
    'tenant_lifecycle',
  ]);
  for (const { name } of ledger.all("SELECT name FROM sqlite_master WHERE type='table'")) {
    if (!allowed.has(name)) continue;
    if (ledger.all(`PRAGMA table_info(${name})`).some((column) => column.name === 'owner_id')) {
      output.records[name] = ledger.all(`SELECT * FROM ${name} WHERE owner_id=?`, owner);
    } else if (name === 'allocations') {
      output.records.allocations = ledger.all(
        'SELECT a.* FROM allocations a JOIN payments p ON p.id=a.payment_id WHERE p.owner_id=?',
        owner,
      );
    }
  }
  output.records.tenant_accounts = ledger.all(
    'SELECT tenant_id,account_ref,activated_at FROM tenant_accounts WHERE owner_id=?',
    owner,
  );
  output.records.tenant_documents = ledger.all(
    'SELECT id,tenant_id,name,content_type,size,kind,status,created_at,deleted_at FROM tenant_documents WHERE owner_id=?',
    owner,
  );
  return output;
}

export function createApp(ledger, frontend, options = {}) {
  const production = options.production ?? process.env.NODE_ENV === 'production';
  const origin = options.origin ?? process.env.PUBLIC_ORIGIN ?? '';
  const env = options.env ?? process.env;
  const trustedOrigins = new Set([
    origin,
    ...String(env.ADDITIONAL_APP_ORIGINS || '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => /^https:\/\/[^/?#]+$/.test(v)),
  ]);
  const whatsapp = new WhatsAppReceipts(ledger, { env, ...options.whatsapp });
  const documents = new TenantDocuments(ledger, {
    storage: options.storage === undefined ? r2Storage(env) : options.storage,
  });
  const accounts = new Accounts(ledger, {
    origin,
    secureCookies: options.secureCookies ?? production,
    requireEmailVerification: options.requireEmailVerification ?? production,
    sendMail: options.sendMail ?? configuredMailer(env),
  });
  const administration = new Administration(ledger, accounts, env, options.operations);
  const tenantLifecycle = new TenantLifecycle(ledger, accounts, documents);
  const business = new BusinessRecords(ledger);
  const subscriptions = new Subscriptions(ledger, administration);
  const tenantPortal = new TenantPortal(ledger, accounts, env, options.secureCookies ?? production);
  const offline = new OfflineRecords(ledger, business, tenantPortal, tenantLifecycle);
  const billing = new Billing(ledger, {
    paymentProvider: options.billingProvider,
    smsProvider: options.smsProvider === undefined ? configuredSms(env) : options.smsProvider,
    testActions: !production && options.billingTestMode !== false,
    blockedSampleCutoff: env.SMS_BLOCKED_SAMPLE_CUTOFF,
  });
  let smsTimer = null;
  const messaging = new Messaging(ledger, billing, {
    wake:
      options.wakeSms ||
      (async () => {
        if (smsTimer || !billing.smsProvider) return;
        smsTimer = setTimeout(async () => {
          smsTimer = null;
          try {
            await messaging.tick();
            if (messaging.pending()) await messaging.wake();
          } catch {}
        }, 50);
        smsTimer.unref?.();
      }),
    suspended: (id) => accounts.isSuspended(id),
    deliveryToken: env.SMS_DELIVERY_TOKEN || '',
  });
  if (messaging.pending()) void messaging.wake();
  const trustedProxies = new Set(
    (options.trustedProxyIps ?? process.env.TRUST_PROXY_IPS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    res.once('finish', () => {
      if (!req.url?.startsWith('/api/')) return;
      try {
        administration.record(
          res.statusCode,
          Date.now() - started,
          /^\/api\/(?:(?:mobile|tenant)\/)?login(?:\?|$)/.test(req.url) && res.statusCode >= 400,
        );
      } catch {
        console.error(JSON.stringify({ event: 'monitoring.write_failed' }));
      }
    });
    const requestId = randomUUID();
    for (const [name, value] of Object.entries({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'X-Request-ID': requestId,
    }))
      res.setHeader(name, value);
    if (production) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'" +
          adsScriptSources +
          "; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:" +
          adsNetworkSources +
          '; frame-src' +
          adsNetworkSources +
          "; connect-src 'self'" +
          adsNetworkSources +
          "; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
    }
    const reply = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const attachment = (bytes, type, filename) => {
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': bytes.length,
        'Cache-Control': 'private,no-store',
      });
      res.end(bytes);
    };
    let dateContext;
    try {
      const url = new URL(req.url, 'http://localhost');
      for (const [name, value] of Object.entries(searchHeaders(url))) res.setHeader(name, value);
      const path = url.pathname;
      let decoded = path;
      for (let count = 0; count < 4; count++) {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      }
      const resourcePath = decoded.replaceAll('\\', '/').toLowerCase();
      if (
        resourcePath.startsWith('/@fs/') ||
        /(^|\/)(data|backend|tests|docs|scripts|\.git)(\/|$)/.test(resourcePath) ||
        /(^|\/)\.env(?:\.|\/|$)/.test(resourcePath)
      )
        return reply({ error: 'Route not found' }, 404);
      if (req.method === 'GET' && ['/api/health', '/api/ready'].includes(path)) {
        ledger.one('SELECT 1');
        if (path === '/api/ready' && options.readyCheck && !options.readyCheck())
          return reply({ status: 'not-ready' }, 503);
        if (path === '/api/ready' && production && !existsSync(join(root, 'dist', 'index.html')))
          return reply({ status: 'not-ready' }, 503);
        const backup = options.operations?.backupStatus?.();
        return reply({
          status: 'ok',
          service: 'Nyumba',
          time_zone: 'Africa/Kampala',
          ...(backup
            ? {
                protection: {
                  status: backup.status,
                  verified_at: backup.last_verified,
                  diagnostic: backup.diagnostic,
                },
              }
            : {}),
        });
      }
      if (req.method === 'GET' && path === '/api/config')
        return reply({
          recovery_available: Boolean(accounts.sendMail),
          recovery_enabled: Boolean(accounts.sendMail),
          email_verification_required: accounts.requireVerification,
          whatsapp_available: false,
          storage_available: documents.available,
          mail_provider: env.BREVO_API_KEY ? 'brevo' : accounts.sendMail ? 'smtp' : null,
          monitoring_dsn: sentryDsn(env.SENTRY_BROWSER_DSN),
          monitoring_release: env.CF_VERSION_METADATA?.id || null,
        });
      if (req.method === 'GET' && path === '/api/webhooks/whatsapp') {
        const challenge = whatsapp.verifyChallenge(url);
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(challenge);
      }
      if (req.method === 'GET' && path === '/api/plans')
        return reply({
          plans: getPlans(ledger),
          founding: billing.allocation('live'),
          lifetime_standard_price: billingConfig(ledger).lifetime_standard_price,
        });
      if (!path.startsWith('/api/')) {
        if (frontend) return frontend(req, res);
        return reply({ error: 'Frontend unavailable' }, 404);
      }
      const write = !['GET', 'HEAD'].includes(req.method);
      const webhook = path === '/api/webhooks/whatsapp' && req.method === 'POST';
      const billingWebhook = path === '/api/webhooks/billing' && req.method === 'POST';
      if (write) {
        if (
          !webhook &&
          !billingWebhook &&
          req.headers.origin &&
          !trustedOrigins.has(req.headers.origin) &&
          req.headers.origin !== (!origin ? `http://${req.headers.host}` : origin)
        )
          return reply({ error: 'Origin not allowed' }, 403);
        if (!billingWebhook && req.headers['sec-fetch-site'] === 'cross-site')
          return reply({ error: 'Cross-site request denied' }, 403);
        if (!(req.headers['content-type'] || '').startsWith('application/json'))
          return reply({ error: 'JSON content required' }, 415);
      }
      let body = {};
      let rawBody;
      if (write) {
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > (/^\/api\/tenants\/[\w-]+\/documents$/.test(path) ? 7 * 1024 * 1024 : 65536))
            throw fail('Request is too large', 413);
          chunks.push(chunk);
        }
        try {
          rawBody = Buffer.concat(chunks);
          body = JSON.parse(rawBody.toString('utf8') || '{}');
        } catch {
          throw fail('Invalid JSON');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body))
          throw fail('JSON object required');
      }
      if (webhook) return reply(whatsapp.webhook(rawBody, req.headers['x-hub-signature-256']));
      if (billingWebhook) return reply(await billing.webhook(rawBody, req.headers));
      const remote = req.socket.remoteAddress || 'unknown';
      const forwarded = String(req.headers['x-forwarded-for'] || '')
        .split(',')
        .map((value) => value.trim())
        .at(-1);
      const ip = options.clientIp
        ? options.clientIp(req)
        : trustedProxies.has(remote) && forwarded && isIP(forwarded)
          ? forwarded
          : remote;
      if (req.method === 'POST' && ['/api/mobile/login', '/api/mobile/register'].includes(path)) {
        const action = path.endsWith('/login') ? 'login' : 'register';
        const result = await accounts[action](body, ip);
        return reply({
          profile: result.profile?.id
            ? { ...result.profile, is_admin: administration.eligible(result.profile.id) }
            : result.profile,
          ...(result.token ? { token: result.token, expires_in: 28800 } : {}),
        });
      }
      if (req.method === 'POST' && ['/api/register', '/api/login'].includes(path)) {
        const result = await accounts[path === '/api/register' ? 'register' : 'login'](body, ip);
        if (result.token) {
          tenantPortal.logout(req.headers.cookie);
          res.setHeader('Set-Cookie', [
            accounts.cookie(result.token),
            tenantPortal.cookie('', true),
          ]);
        }
        return reply(
          result.profile?.id
            ? { ...result.profile, is_admin: administration.eligible(result.profile.id) }
            : result.profile,
        );
      }
      if (req.method === 'POST' && ['/api/recovery/request', '/api/forgot-password'].includes(path))
        return reply(await accounts.requestRecovery(body, ip));
      if (req.method === 'POST' && ['/api/recovery/reset', '/api/reset-password'].includes(path)) {
        const result = await accounts.resetPassword(body, ip);
        res.setHeader('Set-Cookie', accounts.cookie('', true));
        return reply(result);
      }
      if (req.method === 'POST' && path === '/api/verify-email')
        return reply(accounts.verifyEmail(body.token));
      if (req.method === 'POST' && path === '/api/verification/request')
        return reply(await accounts.requestVerification(body, ip));
      if (req.method === 'POST' && path === '/api/tenant/setup/check')
        return reply(tenantPortal.checkSetup(body, ip));
      if (
        req.method === 'POST' &&
        ['/api/tenant/setup/activate', '/api/tenant/login'].includes(path)
      ) {
        const result = await tenantPortal[path.endsWith('/activate') ? 'activate' : 'login'](
          body,
          ip,
        );
        const previous = accounts.session(req.headers.cookie);
        if (previous) ledger.run('DELETE FROM sessions WHERE token_hash=?', previous.tokenHash);
        res.setHeader('Set-Cookie', [tenantPortal.cookie(result.token), accounts.cookie('', true)]);
        return reply(result.profile);
      }
      const authorization = req.headers.authorization;
      const bearer =
        typeof authorization === 'string' ? /^Bearer ([a-f0-9]{64})$/.exec(authorization) : null;
      const session = authorization
        ? bearer
          ? accounts.session(`nyumba_session=${bearer[1]}`)
          : null
        : accounts.session(req.headers.cookie);
      const tenantSession =
        !authorization && !session ? tenantPortal.session(req.headers.cookie) : null;
      if (tenantSession) {
        if (!(req.method === 'POST' && path === '/api/logout'))
          tenantPortal.checkAccess(tenantSession.tenant_id, tenantSession.owner_id);
        res.setHeader('Set-Cookie', tenantPortal.cookie(tenantSession.token));
        if (req.method === 'GET' && path === '/api/me')
          return reply(tenantPortal.profile(tenantSession.tenant_id));
        if (req.method === 'POST' && path === '/api/logout') {
          tenantPortal.logout(req.headers.cookie);
          res.setHeader('Set-Cookie', tenantPortal.cookie('', true));
          return reply({ ok: true });
        }
        if (req.method === 'GET' && path === '/api/tenant/history')
          return reply(tenantPortal.history(tenantSession, Object.fromEntries(url.searchParams)));
        const ownReceipt = path.match(/^\/api\/receipts\/([\w-]+)(\/pdf)?$/);
        if (req.method === 'GET' && ownReceipt) {
          const record = tenantPortal.receipt(tenantSession, ownReceipt[1]);
          return ownReceipt[2]
            ? attachment(
                await receiptPdf(record, url.searchParams.get('paper') || 'A4'),
                'application/pdf',
                `nyumba-${record.number}.pdf`,
              )
            : reply(record);
        }
        return reply(
          { error: 'Your tenant account can only view your own rent records and receipts' },
          403,
        );
      }
      const smsReport = path.match(/^\/api\/integrations\/sms\/delivery\/([a-f0-9]{64})$/);
      if (smsReport && req.method === 'POST') return reply(messaging.delivery(smsReport[1], body));
      if (!session) return reply({ error: 'Please sign in', code: 'session_required' }, 401);
      const owner = session.owner_id;
      if (
        administration.isAdmin(owner) &&
        !path.startsWith('/api/admin/') &&
        !['/api/me', '/api/logout', '/api/password', '/api/change-password'].includes(path)
      )
        return reply(
          { error: 'This account is for system administration only', code: 'admin_only_account' },
          403,
        );
      const portalRoute = path.match(/^\/api\/tenants\/([\w-]+)\/access$/);
      if (portalRoute && req.method === 'GET')
        return reply(tenantPortal.status(owner, portalRoute[1]));
      if (portalRoute && req.method === 'POST')
        return reply(await tenantPortal.regenerate(session, portalRoute[1], body, ip));
      dateContext = { owner, path, body };
      if (path === '/api/storage' && req.method === 'GET') return reply(documents.usage(owner));
      if (path === '/api/messaging' && req.method === 'GET')
        return reply(messaging.overview(owner));
      if (path === '/api/messaging/settings' && req.method === 'POST')
        return reply(messaging.settings(owner, body));
      if (path === '/api/messaging/batches' && req.method === 'POST') {
        accounts.limit('sms-broadcast', ip, owner);
        return reply(await messaging.create(owner, body), 201);
      }
      if (path === '/api/admin/storage' && req.method === 'GET') {
        administration.requireVerified(session);
        return reply(
          adminStorage(
            ledger,
            (id) => administration.isAdmin(id),
            documents.storage?.kind || 'private-storage',
          ),
        );
      }
      if (path === '/api/billing' && req.method === 'GET') return reply(billing.overview(owner));
      if (path === '/api/billing/sms' && req.method === 'GET')
        return reply(billing.smsBalance(owner));
      if (path === '/api/billing/sms/connection' && req.method === 'GET') {
        accounts.limit('sms-connection', ip, owner);
        const result = billing.smsProvider?.balance
          ? await billing.smsProvider.balance()
          : { status: 'not_configured' };
        // A landlord may check connectivity, but cannot read the shared supplier wallet.
        return reply({
          status:
            result.status === 'ok' && result.balance === 0
              ? 'supplier_wallet_empty'
              : result.status,
          reason: result.reason || null,
          http_status: result.http_status || null,
        });
      }
      if (path === '/api/billing/checkouts' && req.method === 'POST') {
        accounts.limit('billing-checkout', ip, owner);
        return reply(await billing.checkout(owner, body), 201);
      }
      const checkoutAction = path.match(
        /^\/api\/billing\/checkouts\/([\w-]+)\/(cancel|test-result)$/,
      );
      if (checkoutAction && req.method === 'POST')
        return reply(
          checkoutAction[2] === 'cancel'
            ? billing.cancel(owner, checkoutAction[1])
            : billing.testResult(owner, checkoutAction[1], body.status),
        );
      // Existing Android versions already support protected /api/receipts/*/pdf downloads.
      // Keep software purchases in their own tables while reusing that native download route.
      const billingReceipt =
        path.match(/^\/api\/billing\/receipts\/([\w-]+)(\/pdf)?$/) ||
        path.match(/^\/api\/receipts\/purchase-([\w-]+)(\/pdf)$/);
      if (billingReceipt && req.method === 'GET') {
        const record = billing.purchaseReceipt(owner, billingReceipt[1]);
        return billingReceipt[2]
          ? attachment(
              await purchaseReceiptPdf(record),
              'application/pdf',
              `Nyumba-purchase-${record.number}.pdf`,
            )
          : reply(record);
      }
      if (path === '/api/billing/sms/reminders' && req.method === 'POST') {
        accounts.limit('sms-reminder', ip, owner);
        return reply(await billing.sendReminder(owner, body));
      }
      if (path === '/api/offline/bootstrap' && req.method === 'GET')
        return reply(offline.bootstrap(owner));
      if (path === '/api/offline/sync' && req.method === 'POST') {
        if (body.owner_id !== owner)
          throw fail(
            'Sign in to the original landlord account before syncing this workspace.',
            403,
          );
        return reply(offline.apply(owner, body), 201);
      }
      if (
        req.method === 'POST' &&
        path === '/api/tenancies' &&
        body.tenant_id &&
        tenantLifecycle.state(owner, body.tenant_id) !== 'active'
      )
        throw fail('Restore this tenant before assigning a room');
      const tenantLife = path.match(
        /^\/api\/tenants\/([\w-]+)\/(archive|restore|deletion-request|deletion-confirm)$/,
      );
      if (tenantLife && req.method === 'POST') {
        const [, id, action] = tenantLife;
        if (action === 'archive')
          return reply(
            ledger.transaction(() => {
              const result = tenantLifecycle.archive(owner, id);
              tenantPortal.refreshSessions(id, owner);
              return result;
            }),
          );
        if (action === 'restore') return reply(tenantLifecycle.restore(owner, id));
        if (action === 'deletion-request')
          return reply(await tenantLifecycle.request(session, id, ip));
        return reply(await tenantLifecycle.confirm(session, id, body.code, ip));
      }
      if (path === '/api/admin/status' && req.method === 'GET')
        return reply(administration.status(session));
      if (path === '/api/admin/sms' && req.method === 'GET') {
        administration.requireVerified(session);
        return reply(
          await smsOperations(
            ledger,
            billing,
            {
              isAdmin: (id) => administration.isAdmin(id),
              isSuspended: (id) => accounts.isSuspended(id),
            },
            Number(url.searchParams.get('unit_cost') || env.SMS_ESTIMATED_UNIT_COST_UGX || 35),
          ),
        );
      }
      if (path === '/api/admin/billing/config' && req.method === 'POST') {
        await administration.requirePassword(session, body.password, ip);
        const result = ledger.transaction(() => {
          const saved = billing.configure(body.settings || {});
          ledger.audit(owner, 'admin.billing_configured', 'billing', { settings: saved.config });
          return saved;
        });
        return reply(result);
      }
      if (path === '/api/admin/subscriptions' && req.method === 'GET')
        return reply(subscriptions.list(session, Object.fromEntries(url.searchParams)));
      const subscription = path.match(/^\/api\/admin\/subscriptions\/([\w-]+)$/);
      if (subscription && req.method === 'POST')
        return reply(await subscriptions.update(session, subscription[1], body, ip));
      if (req.method === 'POST' && path === '/api/admin/recovery/codes')
        return reply(await administration.recoveryCodes(session, body, ip));
      if (req.method === 'POST' && path === '/api/admin/recovery/use')
        return reply(await administration.useRecovery(session, body, ip));
      if (req.method === 'POST' && path === '/api/admin/email/request')
        return reply(await administration.requestEmailChange(session, body, ip));
      if (req.method === 'POST' && path === '/api/admin/email/confirm')
        return reply(await administration.confirmEmailChange(session, body, ip));
      if (path === '/api/admin/challenge' && req.method === 'POST')
        return reply(await administration.challenge(session, ip));
      if (path === '/api/admin/verify' && req.method === 'POST')
        return reply(administration.verify(session, body.code, ip));
      if (path === '/api/admin/overview' && req.method === 'GET')
        return reply(administration.overview(session));
      if (path === '/api/admin/landlords' && req.method === 'GET')
        return reply(administration.landlords(session, Object.fromEntries(url.searchParams)));
      const adminAccountAction = path.match(/^\/api\/admin\/landlords\/([\w-]+)\/action$/);
      if (adminAccountAction && req.method === 'POST')
        return reply(await administration.accountAction(session, adminAccountAction[1], body, ip));
      if (path === '/api/admin/backups' && req.method === 'GET')
        return reply(administration.backupStatus(session));
      if (path === '/api/admin/backups/run' && req.method === 'POST')
        return reply(await administration.runBackup(session, body, ip));
      if (path.startsWith('/api/admin/')) return reply({ error: 'Route not found' }, 404);
      const depositDelete = path.match(/^\/api\/deposits\/([\w-]+)\/delete$/);
      if (depositDelete && req.method === 'POST')
        return reply(business.deleteDeposit(owner, depositDelete[1], body));
      if (path === '/api/imports/tenants' && req.method === 'GET')
        return reply(business.imports(owner));
      const importDelete = path.match(/^\/api\/imports\/tenants\/([\w-]+)\/delete$/);
      if (importDelete && req.method === 'POST')
        return reply(
          business.deleteImport(owner, importDelete[1], body, tenantLifecycle, tenantPortal),
        );
      if (path === '/api/deposits' && req.method === 'GET') return reply(business.deposits(owner));
      if (path === '/api/deposits' && req.method === 'POST')
        return reply(business.recordDeposit(owner, body), 201);
      if (path === '/api/imports/tenants/preview' && req.method === 'POST')
        return reply(business.previewImport(owner, body));
      if (path === '/api/imports/tenants/commit' && req.method === 'POST')
        return reply(business.commitImport(owner, body));
      if (path === '/api/opening-balances' && req.method === 'GET')
        return reply(business.openingBalances(owner));
      if (path === '/api/opening-balances/settle' && req.method === 'POST')
        return reply(
          ledger.transaction(() =>
            tenantPortal.ensureFirst(owner, business.settleOpening(owner, body)),
          ),
          201,
        );
      const tenantDocuments = path.match(/^\/api\/tenants\/([\w-]+)\/documents$/);
      if (
        tenantDocuments &&
        req.method === 'POST' &&
        tenantLifecycle.state(owner, tenantDocuments[1]) !== 'active'
      )
        throw fail(
          'Restore the tenant before uploading documents. Removed personal details cannot be restored.',
        );
      if (tenantDocuments && req.method === 'GET')
        return reply(documents.list(owner, tenantDocuments[1]));
      if (tenantDocuments && req.method === 'POST')
        return reply(await documents.upload(owner, tenantDocuments[1], body), 201);
      const tenantDocument = path.match(/^\/api\/documents\/([\w-]+)$/);
      if (tenantDocument && req.method === 'DELETE')
        return reply(await documents.delete(owner, tenantDocument[1]));
      if (tenantDocument && req.method === 'GET') {
        const file = await documents.download(owner, tenantDocument[1]);
        res.writeHead(200, {
          'Content-Type': file.type,
          'Content-Disposition': `attachment; filename="document"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        });
        return res.end(file.bytes);
      }
      const whatsappReceipt = path.match(/^\/api\/receipts\/([\w-]+)\/whatsapp$/);
      if (whatsappReceipt && req.method === 'POST')
        return reply(
          { error: 'Automatic WhatsApp sending is disabled. Download or share the PDF manually.' },
          410,
        );
      if (req.method === 'POST' && path === '/api/logout') {
        ledger.run('DELETE FROM sessions WHERE token_hash=?', session.tokenHash);
        res.setHeader('Set-Cookie', accounts.cookie('', true));
        return reply({ ok: true });
      }
      if (req.method === 'GET' && path === '/api/me')
        return reply({
          ...accounts.publicProfile(owner),
          is_admin: administration.eligible(owner),
        });
      if (req.method === 'PUT' && path === '/api/profile')
        return reply(accounts.updateProfile(owner, body));
      if (req.method === 'POST' && ['/api/password', '/api/change-password'].includes(path)) {
        const result = await accounts.changePassword(owner, body);
        res.setHeader('Set-Cookie', accounts.cookie('', true));
        return reply(result);
      }
      if (req.method === 'GET' && path === '/api/account/export') {
        const payload = Buffer.from(JSON.stringify(ownerExport(ledger, owner), null, 2));
        ledger.audit(owner, 'account.export', owner);
        return attachment(payload, 'application/json; charset=utf-8', 'nyumba-account-export.json');
      }
      if (req.method === 'GET' && path === '/api/printing/test')
        return attachment(
          await printerTestPdf(url.searchParams.get('paper') || 'A4'),
          'application/pdf',
          'nyumba-printer-alignment.pdf',
        );
      if (req.method === 'GET' && path === '/api/portfolio') {
        const data = ledger.portfolio(owner),
          states = ledger.all(
            'SELECT tenant_id,state,portal_until FROM tenant_lifecycle WHERE owner_id=?',
            owner,
          );
        data.tenants = data.tenants.map((t) => ({
          ...t,
          lifecycle: states.find((s) => s.tenant_id === t.id)?.state || 'active',
          portal_until: states.find((s) => s.tenant_id === t.id)?.portal_until || null,
        }));
        return reply(data);
      }
      const rentContext = path.match(/^\/api\/tenancies\/([\w-]+)\/rent-context$/);
      if (req.method === 'GET' && rentContext) {
        ledger.owned('tenancies', rentContext[1], owner);
        const rental = ledger.one(
          'SELECT n.*,t.name tenant_name,t.phone,u.number unit,p.name property FROM tenancies n JOIN tenants t ON t.id=n.tenant_id JOIN units u ON u.id=n.unit_id JOIN properties p ON p.id=u.property_id WHERE n.id=? AND n.owner_id=? AND t.owner_id=? AND u.owner_id=? AND p.owner_id=?',
          rentContext[1],
          owner,
          owner,
          owner,
          owner,
        );
        if (!rental) throw fail('Rental not found', 404);
        if (rental.cancelled_at || (rental.end_date && rental.end_date <= today()))
          throw fail('This room assignment has ended');
        return reply({
          ...rental,
          rent: ledger.rentAt(owner, rental.id, today()),
          ...ledger.suggestRentPeriod(owner, rental.id),
        });
      }
      if (req.method === 'GET' && path === '/api/tenants/search') {
        const query = (url.searchParams.get('q') || '').trim();
        if (query.length < 2) return reply({ tenants: [], next_cursor: null });
        if (query.length > 200) throw fail('Tenant name is too long');
        const cursor = Number(url.searchParams.get('cursor') || 0);
        if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > 100000)
          throw fail('Invalid search cursor');
        const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
        const matches = ledger.all(
          "SELECT id,name,phone FROM tenants WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM tenant_lifecycle l WHERE l.tenant_id=tenants.id) AND name LIKE ? ESCAPE '\\' ORDER BY name,id LIMIT 21 OFFSET ?",
          owner,
          pattern,
          cursor,
        );
        const tenants = matches.slice(0, 20).map((tenant) => ({
          ...tenant,
          rentals: ledger
            .all(
              `
          SELECT t.id,t.start_date,t.end_date,t.rent,t.frequency,t.billing_start,u.number unit,p.name property
          FROM tenancies t JOIN units u ON u.id=t.unit_id JOIN properties p ON p.id=u.property_id
          WHERE t.owner_id=? AND t.tenant_id=? AND t.cancelled_at IS NULL AND u.owner_id=? AND p.owner_id=? ORDER BY t.start_date DESC LIMIT 100`,
              owner,
              tenant.id,
              owner,
              owner,
            )
            .map((rental) => ({
              ...rental,
              rent:
                typeof ledger.rentAt === 'function'
                  ? ledger.rentAt(owner, rental.id, today())
                  : rental.rent,
              ...ledger.suggestRentPeriod(owner, rental.id),
            })),
        }));
        return reply({ tenants, next_cursor: matches.length > 20 ? cursor + 20 : null });
      }
      if (req.method === 'POST' && /^\/api\/(properties|units|tenants|tenancies)$/.test(path)) {
        const result = ledger.transaction(() => {
          const created = ledger.create(owner, path.slice(5), body);
          if (path === '/api/tenancies') tenantPortal.refreshSessions(body.tenant_id, owner);
          return created;
        });
        return reply(result, 201);
      }
      const deleteProperty = path.match(/^\/api\/properties\/([\w-]+)$/);
      if (req.method === 'DELETE' && deleteProperty)
        return reply(await accounts.deleteProperty(owner, deleteProperty[1], body, ip));
      const numberedUnits = path.match(/^\/api\/properties\/([\w-]+)\/units\/batch$/);
      if (req.method === 'POST' && numberedUnits)
        return reply(ledger.addNumberedUnits(owner, numberedUnits[1], body), 201);
      const edit = path.match(/^\/api\/(properties|units|tenants)\/([\w-]+)$/);
      if (req.method === 'PUT' && edit) {
        if (edit[1] === 'tenants' && tenantLifecycle.state(owner, edit[2]) !== 'active')
          throw fail(
            'Restore the tenant before editing. Removed personal details cannot be restored.',
          );
        return reply(ledger.edit(owner, edit[1], edit[2], body));
      }
      const end = path.match(/^\/api\/tenancies\/([\w-]+)\/end$/);
      if (req.method === 'POST' && end) {
        const result = ledger.transaction(() => {
          const ended = ledger.endTenancy(owner, end[1], body.end_date);
          tenantPortal.refreshSessions(ledger.owned('tenancies', end[1], owner).tenant_id, owner);
          return ended;
        });
        return reply(result);
      }
      const rates = path.match(/^\/api\/tenancies\/([\w-]+)\/rates$/);
      if (req.method === 'POST' && rates) return reply(ledger.changeRent(owner, rates[1], body));
      if (req.method === 'POST' && path === '/api/billing') return reply(ledger.billing(owner));
      if (req.method === 'POST' && path === '/api/payments/preview')
        return reply(ledger.preview(owner, body));
      if (req.method === 'POST' && path === '/api/payments')
        return reply(
          ledger.transaction(() => tenantPortal.ensureFirst(owner, ledger.pay(owner, body))),
          201,
        );
      const request = path.match(/^\/api\/payments\/requests\/([\w-]+)$/);
      if (req.method === 'GET' && request) {
        const saved = ledger.one(
          'SELECT r.id FROM payments p JOIN receipts r ON r.payment_id=p.id WHERE p.owner_id=? AND r.owner_id=? AND p.request_key=?',
          owner,
          owner,
          request[1],
        );
        return saved
          ? reply(tenantPortal.ensureFirst(owner, ledger.receipt(owner, saved.id)))
          : reply({ error: 'Record not found' }, 404);
      }
      const correction = path.match(/^\/api\/payments\/([\w-]+)\/correct$/);
      if (req.method === 'POST' && correction)
        return reply(ledger.correct(owner, correction[1], body), 201);
      const receipt = path.match(/^\/api\/receipts\/([\w-]+)(\/pdf)?$/);
      if (req.method === 'GET' && receipt) {
        const record = tenantPortal.ensureFirst(owner, ledger.receipt(owner, receipt[1]));
        if (!receipt[2]) return reply(record);
        ledger.audit(owner, 'receipt.download', record.id);
        return attachment(
          await receiptPdf(record, url.searchParams.get('paper') || 'A4'),
          'application/pdf',
          `nyumba-${record.number}.pdf`,
        );
      }
      const filters = Object.fromEntries(url.searchParams);
      if (req.method === 'GET' && path === '/api/reports')
        return reply(ledger.report(owner, filters));
      if (req.method === 'GET' && path === '/api/reports/pdf') {
        const report = ledger.report(owner, filters);
        ledger.audit(owner, 'report.download', owner, filters);
        return attachment(await reportPdf(report), 'application/pdf', 'nyumba-rent-report.pdf');
      }
      if (req.method === 'GET' && path === '/api/export') {
        const report = ledger.report(owner, filters);
        const rows = [['Receipt', 'Payment date', 'Tenant', 'Property', 'Unit', 'UGX', 'Status']];
        for (const payment of report.payments) {
          const record = payment.snapshot || ledger.receipt(owner, payment.receipt_id);
          rows.push([
            record.number,
            record.payment_date,
            record.tenant_name,
            record.property,
            record.unit,
            record.amount,
            payment.corrected ? 'Corrected' : payment.reversed ? 'Historical reversed' : 'Valid',
          ]);
        }
        ledger.audit(owner, 'report.export', owner, filters);
        return attachment(
          Buffer.from('\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')),
          'text/csv; charset=utf-8',
          'nyumba-collections.csv',
        );
      }
      return reply({ error: 'Route not found' }, 404);
    } catch (error) {
      let suggestions = [];
      if (dateContext && /date|period|move-in|billing|overlapping/i.test(error.message || '')) {
        try {
          suggestions = dateSuggestions(
            ledger,
            dateContext.owner,
            dateContext.path,
            dateContext.body,
          );
        } catch {}
      }
      const constraint = /constraint|UNIQUE|CHECK|overlapping/i.test(error.message || '');
      const internal =
        (Boolean(error.code && /SQLITE/.test(error.code)) || error instanceof TypeError) &&
        !constraint;
      const status = error.status || (internal ? 500 : constraint ? 409 : 400);
      if (status === 500) {
        try {
          options.operations?.reportError?.(error);
        } catch {}
      }
      if (status >= 500)
        console.error(
          JSON.stringify({
            event: 'request.failed',
            request_id: requestId,
            status,
            code: error.code || 'operation_failed',
          }),
        );
      return reply(
        {
          error: internal
            ? 'Unable to complete this request. Please try again or contact support.'
            : /overlapping tenancy/i.test(error.message || '')
              ? 'This unit is still assigned to an earlier tenancy. The previous tenant has been deleted, so Nyumba is repairing that old assignment. Please try again in a moment.'
              : /UNIQUE constraint/.test(error.message)
                ? 'This record already exists'
                : (error.message || 'Unable to complete request') +
                (suggestions.length
                  ? ' Suggested valid dates: ' +
                    suggestions
                      .map((s) =>
                        Object.entries(s)
                          .map(([k, v]) => k.replaceAll('_', ' ') + ': ' + v)
                          .join('; '),
                      )
                      .join(' or ')
                  : ''),
          date_suggestions: suggestions,
          request_id: requestId,
          ...(['admin_verification_required', 'offline_payload_changed'].includes(error.code)
            ? { code: error.code }
            : {}),
        },
        status,
      );
    }
  });
  server.accounts = accounts;
  server.billing = billing;
  server.messaging = messaging;
  server.on('close', () => {
    if (smsTimer) clearTimeout(smsTimer);
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  return server;
}

export async function startServer(env = process.env) {
  const production = env.NODE_ENV === 'production';
  if (production) {
    if (!env.PUBLIC_ORIGIN || !/^https:\/\/[^/]+$/.test(env.PUBLIC_ORIGIN))
      throw new Error(
        'Production requires PUBLIC_ORIGIN=https://your-domain without a trailing slash',
      );
    if ((!env.BREVO_API_KEY && !env.SMTP_HOST) || !env.MAIL_FROM)
      throw new Error(
        'Configure BREVO_API_KEY (or SMTP_HOST) and MAIL_FROM for production account verification/recovery',
      );
    if (!env.NYUMBA_DATA_DIR || !env.BACKUP_DIR || !env.BACKUP_KEY)
      throw new Error('Production requires persistent NYUMBA_DATA_DIR, BACKUP_DIR and BACKUP_KEY');
    backupKey(env.BACKUP_KEY);
    if (!existsSync(join(root, 'dist', 'index.html')))
      throw new Error('Build Nyumba before production startup');
  }
  const dataDirectory = resolve(env.NYUMBA_DATA_DIR || join(root, 'data'));
  if (production) {
    const publicDirectory = resolve(root, 'dist');
    for (const directory of [dataDirectory, resolve(env.BACKUP_DIR)]) {
      if (directory === publicDirectory || directory.startsWith(publicDirectory + sep))
        throw new Error('Database and backups must stay outside the built public directory');
    }
    if (resolve(env.BACKUP_DIR) === dataDirectory)
      throw new Error('BACKUP_DIR must be separate from NYUMBA_DATA_DIR');
  }
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const ledger = new Ledger(join(dataDirectory, 'nyumba.sqlite'));
  let vite;
  let frontend = productionAssets();
  if (!production && env.NYUMBA_LOCAL_BUILT !== 'true') {
    const { createServer } = await import('vite');
    vite = await createServer({
      root,
      base: '/',
      server: {
        middlewareMode: true,
        fs: {
          deny: [
            '.env',
            '.env.*',
            '*.{crt,pem}',
            '**/.git/**',
            '**/data/**',
            '**/backend/**',
            '**/tests/**',
            '**/docs/**',
            '**/scripts/**',
          ],
        },
      },
      appType: 'spa',
    });
    frontend = (req, res) => vite.middlewares(req, res);
  }
  let billingHealthy = true;
  let lastBackupAt = 0;
  const server = createApp(ledger, frontend, {
    production,
    origin: env.PUBLIC_ORIGIN || '',
    secureCookies: production,
    trustedProxyIps: env.TRUST_PROXY_IPS || '',
    requireEmailVerification: production,
    env,
    sendMail: configuredMailer(env),
    readyCheck: () =>
      !production || (billingHealthy && lastBackupAt > Date.now() - 48 * 60 * 60 * 1000),
  });
  const runBilling = () => {
    try {
      for (const { id } of ledger.all('SELECT id FROM landlords')) ledger.billing(id);
      billingHealthy = true;
    } catch (error) {
      billingHealthy = false;
      console.error(
        JSON.stringify({ event: 'billing.failed', code: error.code || 'operation_failed' }),
      );
    }
  };
  runBilling();
  const billingTimer = setInterval(runBilling, 15 * 60 * 1000);
  billingTimer.unref();
  let backupRunning = false;
  const runBackup = async () => {
    if (!env.BACKUP_DIR || !env.BACKUP_KEY || backupRunning) return;
    backupRunning = true;
    try {
      const name = `nyumba-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}.nyb`;
      await createBackup(ledger.db, join(resolve(env.BACKUP_DIR), name), env.BACKUP_KEY);
      lastBackupAt = Date.now();
      await pruneBackups(env.BACKUP_DIR, Number(env.BACKUP_RETENTION_DAYS || 30));
      console.log(JSON.stringify({ event: 'backup.completed', filename: name }));
    } catch (error) {
      console.error(
        JSON.stringify({ event: 'backup.failed', code: error.code || 'backup_failed' }),
      );
    } finally {
      backupRunning = false;
    }
  };
  await runBackup();
  if (production && (!billingHealthy || !lastBackupAt))
    throw new Error(
      'Initial billing or encrypted backup failed. Resolve the logged operation before starting production.',
    );
  const backupTimer = setInterval(runBackup, 24 * 60 * 60 * 1000);
  backupTimer.unref();
  const port = Number(env.PORT || 4173);
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, env.HOST || (production ? '0.0.0.0' : '127.0.0.1'), done);
  });
  console.log(
    `Nyumba ${production ? 'production service' : 'local preview'} listening on port ${port}`,
  );
  const shutdown = async () => {
    clearInterval(billingTimer);
    clearInterval(backupTimer);
    await new Promise((done) => server.close(done));
    await vite?.close();
    ledger.db.close();
  };
  process.once('SIGTERM', () => shutdown().then(() => process.exit(0)));
  process.once('SIGINT', () => shutdown().then(() => process.exit(0)));
  return { server, ledger, shutdown };
}

if (
  (import.meta.url || '').startsWith('file:') &&
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1]
) {
  startServer().catch((error) => {
    console.error(`Nyumba startup failed: ${error.message}`);
    process.exitCode = 1;
  });
}
