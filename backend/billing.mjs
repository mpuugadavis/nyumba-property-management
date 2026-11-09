import { randomUUID } from 'node:crypto';
import { hash, today, addMonths, text } from './ledger.mjs';
import { billingConfig, planAccess, defaultBillingConfig } from './plan-policy.mjs';
import { rentReminder, smsSegments } from './sms.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
export const BILLING_TERMS = 'nyumba-billing-v2-2026-11-09';
const stamp = () => new Date().toISOString();
export function smsCycle(anchor, now = today()) {
  anchor ||= now.slice(0, 7) + '-01';
  let months =
    (Number(now.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
    Number(now.slice(5, 7)) -
    Number(anchor.slice(5, 7));
  if (addMonths(anchor, months) > now) months--;
  return { start: addMonths(anchor, months), end: addMonths(anchor, months + 1) };
}
const integer = (v, label, max = 1e9) => {
  if (!Number.isSafeInteger(v) || v < 1 || v > max) throw fail(`Invalid ${label}`);
  return v;
};
// Providers are injected server-side only. A verifier must authenticate raw notifications
// and return canonical transaction data; client redirects never activate entitlements.
export class Billing {
  constructor(
    db,
    {
      paymentProvider = null,
      smsProvider = null,
      testActions = false,
      blockedSampleCutoff = null,
    } = {},
  ) {
    Object.assign(this, { db, paymentProvider, smsProvider, testActions });
    // Only the known hosted sample attempts before the redirect-mode fix qualify.
    // Workerd rejected every such fetch before any network request was issued.
    if (
      blockedSampleCutoff &&
      /^2026-11-07T/.test(blockedSampleCutoff) &&
      Number.isFinite(Date.parse(blockedSampleCutoff))
    ) {
      db.transaction(() => {
        const suffix =
          ', this is a sample SMS from Nyumba to confirm our messaging service. No payment is requested.';
        const blocked = db.all(
          "SELECT id,owner_id FROM sms_usage WHERE status='unknown' AND provider_id IS NULL AND created_at>='2026-11-07T00:00:00.000Z' AND created_at<? AND substr(body,1,6)='Hello ' AND substr(body,?)=?",
          blockedSampleCutoff,
          -suffix.length,
          suffix,
        );
        for (const row of blocked) {
          db.run(
            "UPDATE sms_usage SET status='failed',updated_at=? WHERE id=? AND status='unknown'",
            stamp(),
            row.id,
          );
          db.audit(row.owner_id, 'sms.sample_not_submitted', row.id, {
            reason: 'unsupported_worker_redirect_mode',
            credits_released: true,
          });
        }
      });
    }
    db.transaction(() => {
      if (db.one('SELECT version FROM schema_migrations WHERE version=4')) return;
      const saved = db.one('SELECT settings FROM billing_config WHERE id=1');
      if (saved) {
        const config = JSON.parse(saved.settings);
        if (!config.sms_packages?.length) {
          config.sms_packages = defaultBillingConfig.sms_packages;
          db.run('UPDATE billing_config SET settings=? WHERE id=1', JSON.stringify(config));
        }
      }
      db.run("INSERT INTO schema_migrations VALUES(4,datetime('now'))");
    });
  }
  expire(mode) {
    this.db.run(
      "UPDATE billing_checkouts SET status='expired',updated_at=? WHERE mode=? AND status='reserved' AND expires_at<=?",
      stamp(),
      mode,
      Date.now(),
    );
  }
  allocation(mode = 'live') {
    this.expire(mode);
    const issued = this.db.one(
      'SELECT COUNT(*) n FROM lifetime_licenses WHERE mode=? AND founding=1',
      mode,
    ).n;
    const reserved = this.db.one(
      "SELECT COUNT(*) n FROM billing_checkouts c WHERE c.mode=? AND c.founding=1 AND c.status='reserved' AND c.expires_at>? AND NOT EXISTS(SELECT 1 FROM lifetime_licenses l WHERE l.checkout_id=c.id)",
      mode,
      Date.now(),
    ).n;
    return {
      limit: 30,
      issued,
      reserved,
      remaining: Math.max(0, 30 - issued - reserved),
      reconciliation_required: issued > 30,
    };
  }
  mode() {
    return this.paymentProvider ? 'live' : 'test';
  }
  smsBalance(owner, now = today()) {
    const access = planAccess(this.db, owner, now);
    const period = smsCycle(access.sms_cycle_anchor, now),
      cycle = period.start;
    // Derived calendar windows reset even if nobody logs in or a scheduled job is missed.
    const boundary = (day) => new Date(Date.parse(day + 'T00:00:00Z') - 3 * 3600000).toISOString();
    this.db.transaction(() => {
      const prior = this.db.one(
        'SELECT credits FROM sms_allowances WHERE owner_id=? AND cycle=?',
        owner,
        cycle,
      );
      this.db.run(
        'INSERT INTO sms_allowances VALUES(?,?,?,?,?) ON CONFLICT(owner_id,cycle) DO UPDATE SET credits=MAX(credits,excluded.credits)',
        owner,
        cycle,
        period.end,
        access.monthly_sms,
        stamp(),
      );
      if (prior && prior.credits < access.monthly_sms)
        this.db.audit(owner, 'sms.allowance_adjusted', cycle, {
          from: prior.credits,
          to: access.monthly_sms,
        });
    });
    const usage = this.db.all(
      'SELECT u.*,COALESCE(s.included,u.included) included_count,COALESCE(s.purchased,u.purchased) purchased_count FROM sms_usage u LEFT JOIN sms_segments s ON s.usage_id=u.id WHERE u.owner_id=? ORDER BY u.created_at,u.id',
      owner,
    );
    const current = usage.filter(
      (u) => u.created_at >= boundary(cycle) && u.created_at < boundary(period.end),
    );
    const included = current
      .filter((u) => u.status !== 'failed')
      .reduce((sum, u) => sum + u.included_count, 0);
    const accepted = current
      .filter((u) => u.status === 'sent')
      .reduce((sum, u) => sum + u.included_count, 0);
    const spent = usage
      .filter((u) => u.status !== 'failed')
      .reduce((sum, u) => sum + u.purchased_count, 0);
    const reserved =
      current
        .filter((u) => !['sent', 'failed'].includes(u.status))
        .reduce((sum, u) => sum + u.included_count, 0) +
      usage
        .filter((u) => !['sent', 'failed'].includes(u.status))
        .reduce((sum, u) => sum + u.purchased_count, 0);
    const bought = this.db.one(
      "SELECT COALESCE(SUM(c.credits),0) n FROM sms_credits c JOIN billing_transactions t ON t.id=c.transaction_id WHERE c.owner_id=? AND c.mode='live' AND t.status='paid'",
      owner,
    ).n;
    const credits = this.db.all(
      "SELECT c.id,c.credits,c.created_at,t.status,b.updated_at FROM sms_credits c JOIN billing_transactions t ON t.id=c.transaction_id JOIN billing_checkouts b ON b.id=t.checkout_id WHERE c.owner_id=? AND c.mode='live' ORDER BY c.created_at DESC LIMIT 50",
      owner,
    );
    return {
      monthly_allowance: access.monthly_sms,
      automation_status:this.db.one('SELECT status FROM sms_auto_days WHERE owner_id=? ORDER BY day DESC LIMIT 1',owner)?.status||null,
      included_used: accepted,
      monthly_used: current
        .filter((u) => u.status === 'sent')
        .reduce((sum, u) => sum + u.included_count + u.purchased_count, 0),
      reserved,
      included_remaining: Math.max(0, access.monthly_sms - included),
      purchased_balance: Math.max(0, bought - spent),
      purchased_debt: Math.max(0, spent - bought),
      cycle,
      total_available: Math.max(0, access.monthly_sms - included) + Math.max(0, bought - spent),
      cycle_ends: period.end,
      provider_available: !!this.smsProvider,
      history: this.db.all(
        'SELECT u.id,u.cycle,COALESCE(s.included,u.included) included,COALESCE(s.purchased,u.purchased) purchased,u.recipient,u.status,u.created_at FROM sms_usage u LEFT JOIN sms_segments s ON s.usage_id=u.id WHERE u.owner_id=? ORDER BY u.created_at DESC,u.id LIMIT 50',
        owner,
      ),
      credits,
      transactions: [
        ...this.db
          .all(
            "SELECT id,details,created_at FROM audit_log WHERE owner_id=? AND action='sms.allowance_adjusted' ORDER BY created_at DESC LIMIT 50",
            owner,
          )
          .map((a) => ({
            id: a.id,
            type: 'Allowance adjustment',
            credits: null,
            created_at: a.created_at,
            detail: `Allowance changed from ${JSON.parse(a.details).from} to ${JSON.parse(a.details).to}`,
          })),
        ...this.db
          .all('SELECT * FROM sms_allowances WHERE owner_id=? ORDER BY cycle DESC LIMIT 50', owner)
          .flatMap((a) => [
            {
              id: 'allowance-' + a.cycle,
              type: 'Monthly allowance',
              credits: a.credits,
              created_at: a.cycle,
              detail: 'Expires ' + a.ends_on,
            },
            ...(a.ends_on <= now
              ? [
                  {
                    id: 'expiry-' + a.cycle,
                    type: 'Allowance expired',
                    credits: null,
                    created_at: a.ends_on,
                    detail: 'Unused included credits expired',
                  },
                ]
              : []),
          ]),
        ...usage.slice(-100).map((u) => ({
          id: u.id,
          type:
            u.status === 'sent'
              ? 'SMS deduction'
              : u.status === 'failed'
                ? 'Reservation released'
                : 'Credits reserved',
          credits: u.status === 'failed' ? 0 : -(u.included_count + u.purchased_count),
          created_at: u.updated_at,
          detail: u.status,
        })),
        ...credits.flatMap((c) => [
          {
            id: c.id,
            type: 'Verified purchase',
            credits: c.credits,
            created_at: c.created_at,
            detail: 'Purchased credits',
          },
          ...(['refunded', 'disputed'].includes(c.status)
            ? [
                {
                  id: c.id + '-refund',
                  type: 'Purchase ' + c.status,
                  credits: -c.credits,
                  created_at: c.updated_at,
                  detail: c.status,
                },
              ]
            : []),
        ]),
      ]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 50),
    };
  }
  overview(owner) {
    const mode = this.mode();
    return this.db.transaction(() => ({
      entitlement: planAccess(this.db, owner),
      sms: this.smsBalance(owner),
      founding: this.allocation('live'),
      lifetime_standard_price: billingConfig(this.db).lifetime_standard_price,
      checkout_mode: mode,
      test_actions_enabled: this.testActions && !this.paymentProvider,
      payment_methods: this.paymentProvider?.methods || [],
      terms_version: BILLING_TERMS,
      sms_packages: billingConfig(this.db).sms_packages,
      checkouts: this.db.all(
        'SELECT id,mode,kind,package,cycle,amount,currency,status,founding,expires_at,provider_reference,created_at FROM billing_checkouts WHERE owner_id=? ORDER BY created_at DESC,id LIMIT 50',
        owner,
      ),
      history: [
        ...this.db.all(
          'SELECT t.*,r.id receipt_id FROM billing_transactions t LEFT JOIN billing_receipts r ON r.transaction_id=t.id WHERE t.owner_id=? ORDER BY t.created_at DESC,t.id LIMIT 100',
          owner,
        ),
        ...this.db
          .all(
            'SELECT id,amount,paid_on,details,created_at FROM subscription_events WHERE owner_id=? AND amount>0 ORDER BY created_at DESC LIMIT 50',
            owner,
          )
          .map((r) => ({
            id: r.id,
            amount: r.amount,
            currency: 'UGX',
            package: JSON.parse(r.details).plan,
            status: 'manually_recorded',
            mode: 'manual',
            created_at: r.paid_on || r.created_at,
            transaction_id: JSON.parse(r.details).reference || r.id,
            period_start: JSON.parse(r.details).start_date,
            period_end: JSON.parse(r.details).end_date,
            receipt_id: 'manual-' + r.id,
          })),
      ].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    }));
  }
  owned(owner, id) {
    const c = this.db.one('SELECT * FROM billing_checkouts WHERE id=? AND owner_id=?', id, owner);
    if (!c) throw fail('Checkout not found', 404);
    return c;
  }
  async checkout(owner, body) {
    if (!this.paymentProvider && !this.testActions)
      throw fail('Online payments are not connected. Purchases are currently unavailable.', 503);
    const key = text(body.request_key, 'Request key', 100),
      kind = body.kind || 'subscription';
    if (body.accept_terms !== true || body.terms_version !== BILLING_TERMS)
      throw fail('Accept the current purchase terms before continuing');
    const fingerprint = hash(
      JSON.stringify({
        kind,
        package: body.package,
        cycle: body.cycle || null,
        terms: BILLING_TERMS,
      }),
    );
    let fresh = false;
    const c = this.db.transaction(() => {
      const prior = this.db.one(
        'SELECT * FROM billing_checkouts WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (prior) {
        if (prior.payload_hash !== fingerprint)
          throw fail('Request key belongs to a different checkout', 409);
        return prior;
      }
      if (!this.db.one('SELECT id FROM landlords WHERE id=?', owner))
        throw fail('Sign in as a landlord', 401);
      const mode = this.mode(),
        config = billingConfig(this.db);
      this.expire(mode);
      if (
        this.db.one(
          'SELECT owner_id FROM lifetime_licenses WHERE owner_id=? AND mode=?',
          owner,
          mode,
        ) &&
        kind !== 'sms'
      )
        throw fail(
          'This account already purchased Lifetime. Contact support about a revoked purchase.',
          409,
        );
      if (
        mode === 'live' &&
        planAccess(this.db, owner).name === 'Nyumba Lifetime' &&
        kind !== 'sms'
      )
        throw fail('No further software subscription is needed', 409);
      if (
        this.db.one(
          "SELECT id FROM billing_checkouts WHERE owner_id=? AND mode=? AND status='reserved' AND expires_at>?",
          owner,
          mode,
          Date.now(),
        )
      )
        throw fail('Finish or cancel your existing checkout first', 409);
      let amount,
        founding = 0,
        cycle = body.cycle || null,
        packageName = body.package;
      if (kind === 'lifetime') {
        if (packageName !== 'Nyumba Lifetime') throw fail('Select Nyumba Lifetime');
        const slots = this.allocation(mode);
        founding = slots.remaining > 0 ? 1 : 0;
        if (!founding && slots.issued < 30)
          throw fail(
            'All founding slots are temporarily reserved. Try again after pending checkouts finish or expire.',
            409,
          );
        if (!founding && !config.lifetime_standard_price)
          throw fail(
            'All founding licenses are allocated. New Lifetime purchases are closed until standard pricing is configured.',
            409,
          );
        amount = founding ? config.founding_price : config.lifetime_standard_price;
        cycle = null;
      } else if (kind === 'subscription') {
        if (
          !['Nyumba Plus', 'Nyumba Pro'].includes(packageName) ||
          !['monthly', 'annual'].includes(cycle)
        )
          throw fail('Choose a monthly or annual Plus or Pro plan');
        amount = config[(packageName === 'Nyumba Plus' ? 'plus_' : 'pro_') + cycle];
        const current = planAccess(this.db, owner);
        if (current.subscription_end && current.name !== packageName)
          throw fail(
            'Contact the administrator to change an active paid plan without losing its remaining period',
            409,
          );
      } else if (kind === 'sms') {
        if (mode !== 'live' && !this.testActions)
          throw fail('SMS purchases are unavailable until online payments are connected.', 503);
        const pack = config.sms_packages.find((p) => p.id === packageName && p.active);
        if (!pack) throw fail('SMS top-up packages are not available yet', 409);
        amount = pack.price;
        cycle = null;
      } else throw fail('Unknown checkout type');
      integer(amount, 'purchase price');
      const id = randomUUID(),
        now = stamp();
      this.db.run(
        'INSERT INTO billing_checkouts(id,owner_id,mode,kind,package,cycle,amount,currency,status,founding,expires_at,provider,provider_reference,request_key,payload_hash,terms_version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        mode,
        kind,
        packageName,
        cycle,
        amount,
        'UGX',
        'reserved',
        founding,
        Date.now() + 15 * 60000,
        this.paymentProvider?.name || 'internal-test',
        null,
        key,
        fingerprint,
        BILLING_TERMS,
        now,
        now,
      );
      if (kind === 'sms')
        this.db.run(
          'UPDATE billing_checkouts SET details=? WHERE id=?',
          JSON.stringify({
            sms_credits: config.sms_packages.find((p) => p.id === packageName).credits,
          }),
          id,
        );
      this.db.run(
        'INSERT INTO billing_terms_acceptances VALUES(?,?,?,?)',
        id,
        owner,
        BILLING_TERMS,
        stamp(),
      );
      this.db.audit(owner, 'billing.checkout_created', id, { mode, kind, amount, founding });
      fresh = true;
      return this.owned(owner, id);
    });
    if (fresh && this.paymentProvider) {
      try {
        const remote = await this.paymentProvider.createCheckout({
          id: c.id,
          amount: c.amount,
          currency: c.currency,
          idempotencyKey: c.id,
          expires_at: c.expires_at,
        });
        if (typeof remote.reference !== 'string' || remote.reference.length > 200)
          throw Error('Provider reference missing');
        this.db.run(
          'UPDATE billing_checkouts SET provider_reference=? WHERE id=?',
          remote.reference,
          c.id,
        );
      } catch (error) {
        this.db.run(
          "UPDATE billing_checkouts SET status='failed',updated_at=? WHERE id=? AND status='reserved'",
          stamp(),
          c.id,
        );
        throw fail(
          'Checkout could not be prepared. No entitlement was activated. Please retry with a new checkout.',
          503,
        );
      }
    }
    return this.owned(owner, c.id);
  }
  cancel(owner, id) {
    return this.db.transaction(() => {
      this.owned(owner, id);
      this.db.run(
        "UPDATE billing_checkouts SET status='cancelled',updated_at=? WHERE id=? AND status='reserved'",
        stamp(),
        id,
      );
      return this.owned(owner, id);
    });
  }
  async webhook(raw, headers) {
    if (!this.paymentProvider?.verifyNotification)
      throw fail('Online payments are not configured', 503);
    const event = await this.paymentProvider.verifyNotification(raw, headers);
    if (!event) throw fail('Payment notification could not be verified', 401);
    return this.confirm(event, this.paymentProvider.name, 'live');
  }
  testResult(owner, id, status) {
    if (!this.testActions || this.paymentProvider)
      throw fail('Test payment actions are disabled', 403);
    const c = this.owned(owner, id);
    if (c.mode !== 'test') throw fail('Only test checkouts can be simulated', 403);
    if (!['paid', 'failed', 'refunded', 'disputed'].includes(status))
      throw fail('Invalid test result');
    return this.confirm(
      {
        event_id: id + ':' + status,
        transaction_id: 'test-' + id,
        checkout_id: id,
        status,
        amount: c.amount,
        currency: c.currency,
      },
      'internal-test',
      'test',
    );
  }
  confirm(event, provider, mode) {
    const { event_id, transaction_id, checkout_id, status, amount, currency } = event || {};
    text(event_id, 'Event reference', 200);
    text(transaction_id, 'Transaction reference', 200);
    if (!['paid', 'failed', 'refunded', 'disputed'].includes(status))
      throw fail('Unsupported payment state');
    return this.db.transaction(() => {
      const c = this.db.one(
        'SELECT * FROM billing_checkouts WHERE id=? AND mode=? AND provider=?',
        checkout_id,
        mode,
        provider,
      );
      if (!c) throw fail('Payment checkout reference was not found', 404);
      if (amount !== c.amount || currency !== c.currency)
        throw fail('Payment amount or currency does not match', 409);
      const fingerprint = hash(
        JSON.stringify({ transaction_id, checkout_id, status, amount, currency }),
      );
      const prior = this.db.one(
        'SELECT payload_hash FROM billing_payment_events WHERE provider=? AND event_id=?',
        provider,
        event_id,
      );
      if (prior) {
        if (prior.payload_hash !== fingerprint)
          throw fail('Payment event has conflicting details', 409);
        return { ok: true, replayed: true };
      }
      const txn = this.db.one('SELECT * FROM billing_transactions WHERE checkout_id=?', c.id);
      const other = this.db.one(
        'SELECT checkout_id FROM billing_transactions WHERE mode=? AND provider=? AND transaction_id=?',
        mode,
        provider,
        transaction_id,
      );
      if (other && other.checkout_id !== c.id)
        throw fail('Payment reference was already used', 409);
      if (txn && txn.transaction_id !== transaction_id)
        throw fail(
          'A different payment already exists for this checkout; reconcile it with the provider',
          409,
        );
      this.db.run(
        'INSERT INTO billing_payment_events VALUES(?,?,?,?,?,?,?)',
        provider,
        event_id,
        transaction_id,
        c.id,
        status,
        fingerprint,
        stamp(),
      );
      if (txn && ['refunded', 'disputed'].includes(txn.status) && status === 'paid')
        return { ok: true, ignored: true };
      if (status === 'failed') {
        if (!txn)
          this.db.run(
            "UPDATE billing_checkouts SET status='failed',updated_at=? WHERE id=?",
            stamp(),
            c.id,
          );
        return { ok: true };
      }
      if (['refunded', 'disputed'].includes(status)) {
        if (!txn) throw fail('Reconcile a successful payment before a refund or dispute', 409);
        if (txn.status === 'refunded' && status === 'disputed') return { ok: true, ignored: true };
        this.db.run('UPDATE billing_transactions SET status=? WHERE id=?', status, txn.id);
        this.db.run(
          'UPDATE billing_checkouts SET status=?,updated_at=? WHERE id=?',
          status,
          stamp(),
          c.id,
        );
        this.db.run('UPDATE lifetime_licenses SET status=? WHERE checkout_id=?', status, c.id);
        // Entitlements derive from non-revoked purchase periods. Future renewals
        // cannot keep a refunded current period active or erase an earlier paid period.
        this.db.audit(c.owner_id, 'billing.' + status, c.id, { mode });
        return { ok: true };
      }
      if (txn) return { ok: true, replayed: true };
      let review = false;
      if (c.kind === 'lifetime') {
        const existing = this.db.one(
          'SELECT owner_id FROM lifetime_licenses WHERE owner_id=? AND mode=?',
          c.owner_id,
          mode,
        );
        if (existing) review = true;
        if (c.founding) {
          this.expire(mode);
          const slots = this.allocation(mode);
          const holdsOwn = c.status === 'reserved' && c.expires_at > Date.now();
          if (slots.issued >= 30 || (!holdsOwn && slots.remaining === 0)) review = true;
        }
      }
      if (
        c.kind === 'subscription' &&
        mode === 'live' &&
        planAccess(this.db, c.owner_id).name === 'Nyumba Lifetime'
      )
        review = true;
      const id = randomUUID(),
        now = stamp();
      let start = null,
        end = null;
      if (c.kind === 'subscription') {
        const access = planAccess(this.db, c.owner_id);
        if (mode === 'live' && access.subscription_end && access.name !== c.package) review = true;
        start =
          mode === 'live' && access.subscription_end && access.subscription_end > today()
            ? access.subscription_end
            : today();
        end = addMonths(start, c.cycle === 'annual' ? 12 : 1);
      }
      this.db.run(
        'INSERT INTO billing_transactions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        c.id,
        c.owner_id,
        mode,
        provider,
        transaction_id,
        review ? 'review_required' : 'paid',
        amount,
        currency,
        c.package,
        start,
        end,
        now,
      );
      this.db.run(
        'UPDATE billing_checkouts SET status=?,updated_at=? WHERE id=?',
        review ? 'review_required' : 'paid',
        now,
        c.id,
      );
      if (!review) {
        if (c.kind === 'lifetime')
          this.db.run(
            'INSERT INTO lifetime_licenses VALUES(?,?,?,?,?,?)',
            c.owner_id,
            mode,
            c.id,
            'active',
            c.founding,
            now,
          );
        if (c.kind === 'lifetime')
          this.db.run(
            "UPDATE billing_checkouts SET status='cancelled',updated_at=? WHERE owner_id=? AND mode=? AND id<>? AND kind<>'sms' AND status='reserved'",
            now,
            c.owner_id,
            mode,
            c.id,
          );
        if (c.kind === 'sms') {
          const pack = JSON.parse(c.details || '{}');
          // Snapshot the package at checkout. Price/package changes cannot change earned credits.
          if (!pack.sms_credits) throw fail('SMS package snapshot is missing', 409);
          this.db.run(
            'INSERT INTO sms_credits VALUES(?,?,?,?,?,?)',
            randomUUID(),
            c.owner_id,
            mode,
            id,
            pack.sms_credits,
            now,
          );
        }
      }
      const receipt = randomUUID(),
        profile = this.db.one('SELECT name,email FROM landlords WHERE id=?', c.owner_id);
      this.db.run(
        'INSERT INTO billing_receipts VALUES(?,?,?,?,?)',
        receipt,
        id,
        c.owner_id,
        JSON.stringify({
          number: 'NB-' + id.toUpperCase(),
          buyer: profile.name,
          email: profile.email,
          package: c.package,
          kind: c.kind,
          mode,
          amount,
          currency,
          reference: transaction_id,
          date: now,
          period_start: start,
          period_end: end,
          founding: !!c.founding,
          status: review ? 'Payment received — reconciliation required' : 'Paid',
          terms_version: c.terms_version,
        }),
        now,
      );
      this.db.audit(c.owner_id, 'billing.payment_verified', c.id, {
        mode,
        review_required: review,
        receipt,
      });
      return { ok: true, review_required: review, receipt_id: receipt };
    });
  }
  purchaseReceipt(owner, id) {
    if (id.startsWith('manual-')) {
      const e = this.db.one(
        'SELECT * FROM subscription_events WHERE id=? AND owner_id=? AND amount>0',
        id.slice(7),
        owner,
      );
      if (!e) throw fail('Purchase receipt not found', 404);
      const d = JSON.parse(e.details);
      return {
        number: 'NB-M-' + e.id.toUpperCase(),
        buyer: this.db.one('SELECT name FROM landlords WHERE id=?', owner).name,
        package: d.plan,
        kind: 'subscription',
        mode: 'manual',
        amount: e.amount,
        currency: 'UGX',
        reference: d.reference || e.id,
        date: e.paid_on,
        period_start: d.start_date,
        period_end: d.end_date,
        status: 'Fee recorded by administrator',
      };
    }
    const r = this.db.one(
      'SELECT r.snapshot,t.status current_status FROM billing_receipts r JOIN billing_transactions t ON t.id=r.transaction_id WHERE r.id=? AND r.owner_id=?',
      id,
      owner,
    );
    if (!r) throw fail('Purchase receipt not found', 404);
    return { ...JSON.parse(r.snapshot), current_status: r.current_status };
  }
  configure(body) {
    const c = { ...billingConfig(this.db), ...body };
    for (const k of ['plus_monthly', 'plus_annual', 'pro_monthly', 'pro_annual', 'founding_price'])
      integer(c[k], k);
    if (c.founding_limit !== 30) throw fail('The founding allocation is fixed at 30');
    if (c.founding_price !== 300000) throw fail('The founding price is fixed at UGX 300,000');
    if (
      !Number.isFinite(c.maintenance_reserve_percent) ||
      c.maintenance_reserve_percent < 0 ||
      c.maintenance_reserve_percent > 100
    )
      throw fail('Invalid maintenance reserve percentage');
    for (const name of ['Nyumba Free', 'Nyumba Plus', 'Nyumba Pro', 'Nyumba Lifetime'])
      if (
        !Number.isSafeInteger(c.storage_allowances?.[name]) ||
        c.storage_allowances[name] < 1 ||
        c.storage_allowances[name] > 10 * 1024 ** 3
      )
        throw fail('Invalid document storage allowance');
    if (c.lifetime_standard_price !== null)
      integer(c.lifetime_standard_price, 'standard Lifetime price');
    if (!Array.isArray(c.sms_packages) || c.sms_packages.length > 20)
      throw fail('Invalid SMS packages');
    const ids = new Set();
    for (const p of c.sms_packages) {
      if (!/^[a-z0-9_-]{1,40}$/.test(p.id) || ids.has(p.id))
        throw fail('Use distinct SMS package references');
      ids.add(p.id);
      text(p.name, 'SMS package name', 100);
      integer(p.credits, 'SMS credits', 100000);
      integer(p.price, 'SMS package price');
      if (typeof p.active !== 'boolean') throw fail('Invalid SMS availability');
    }
    if (c.advertisement) {
      text(c.advertisement.title, 'Sponsor title', 120);
      text(c.advertisement.text, 'Sponsor text', 250);
      if (
        !/^https:\/\//.test(c.advertisement.url) ||
        new URL(c.advertisement.url).username ||
        new URL(c.advertisement.url).password
      )
        throw fail('Use a public HTTPS sponsor link');
    }
    const clean = Object.fromEntries(Object.keys(defaultBillingConfig).map((k) => [k, c[k]]));
    this.db.run(
      'INSERT INTO billing_config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings',
      JSON.stringify(clean),
    );
    return { ok: true, config: clean };
  }
  async sendReminder(owner, body) {
    if (!this.smsProvider)
      throw fail('SMS sending is not configured. Your credits have not been used.', 503);
    const tenant = this.db.owned('tenants', body.tenant_id, owner),
      sample = body.sample === true;
    if (
      this.db.one(
        'SELECT tenant_id FROM sms_optouts WHERE owner_id=? AND tenant_id=?',
        owner,
        tenant.id,
      )
    )
      throw fail('This tenant has opted out of SMS.', 409);
    const fingerprint = hash(
      JSON.stringify(sample ? { tenant: tenant.id, sample: true } : { tenant: tenant.id }),
    );
    const entry = this.reserveSms(owner, {
      request_key: body.request_key,
      fingerprint,
      sample,
      compose: () => {
        const due = this.db
          .all('SELECT id FROM tenancies WHERE tenant_id=? AND owner_id=?', tenant.id, owner)
          .reduce(
            (sum, t) =>
              sum +
              this.db
                .openCharges(owner, t.id)
                .filter((c) => c.due_date <= today())
                .reduce((s, c) => s + c.balance, 0),
            0,
          );
        if (!due && !sample) throw fail('This tenant has no posted rent due for a reminder');
        const recipient = tenant.phone;
        // The landlord explicitly chooses this tenant; personalize without room or ID details.
        const message = sample
          ? `Hello ${Array.from(tenant.name).slice(0, 32).join('')}, this is a sample SMS from Nyumba to confirm our messaging service. No payment is requested.`
          : rentReminder(tenant.name, due);
        return { recipient, message };
      },
    });
    return this.dispatchSms(owner, entry.id);
  }
  reserveSms(owner, { request_key, fingerprint, compose, sample = false, budget = null }) {
    if (!this.smsProvider)
      throw fail('SMS sending is not configured. Your credits have not been used.', 503);
    const key = text(request_key, 'Request key', 100);
    return this.db.transaction(() => {
      const prior = this.db.one(
        'SELECT * FROM sms_usage WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (prior) {
        if (prior.payload_hash !== fingerprint)
          throw fail('Request key belongs to another reminder', 409);
        return prior;
      }
      if (sample) {
        const priorSample = this.db.one(
          "SELECT * FROM sms_usage WHERE owner_id=? AND payload_hash=? AND (status IN ('queued','sending','unknown') OR (status='sent' AND created_at>?)) ORDER BY created_at DESC LIMIT 1",
          owner,
          fingerprint,
          new Date(Date.now() - 60000).toISOString(),
        );
        if (priorSample) return priorSample;
      }
      let { recipient, message } = compose();
      recipient = String(recipient || '').replace(/[ ()-]/g, '');
      if (!/^(?:\+256|0)7\d{8}$/.test(recipient))
        throw fail('Use a valid Ugandan tenant phone number');
      if (recipient.startsWith('0')) recipient = '+256' + recipient.slice(1);
      const balance = budget || this.smsBalance(owner),
        segments = smsSegments(message);
      if (balance.purchased_debt)
        throw fail('Resolve refunded SMS credits before sending more reminders', 409);
      if (balance.total_available < segments)
        throw fail(
          `This message requires ${segments} SMS credits. Insufficient credits remain.`,
          409,
        );
      const included = Math.min(segments, balance.included_remaining),
        purchased = segments - included,
        id = randomUUID(),
        now = stamp();
      this.db.run(
        'INSERT INTO sms_usage VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        key,
        fingerprint,
        balance.cycle,
        included ? 1 : 0,
        included ? 0 : 1,
        recipient,
        message,
        'queued',
        null,
        now,
        now,
      );
      this.db.run('INSERT INTO sms_segments VALUES(?,?,?)', id, included, purchased);
      if (budget) {
        budget.included_remaining -= included;
        budget.purchased_balance -= purchased;
        budget.total_available -= segments;
      }
      return this.db.one('SELECT * FROM sms_usage WHERE id=?', id);
    });
  }
  async dispatchSms(owner, id) {
    const entry = this.db.one('SELECT * FROM sms_usage WHERE id=? AND owner_id=?', id, owner);
    if (!entry) throw fail('SMS not found', 404);
    if (!this.smsProvider) return { id, status: entry.status };
    if (entry.status !== 'queued') return { id: entry.id, status: entry.status };
    if (
      !this.db.run("UPDATE sms_usage SET status='sending' WHERE id=? AND status='queued'", entry.id)
        .changes
    )
      return { id: entry.id, status: 'sending' };
    // Claim once before contacting the provider. Never resend uncertain attempts:
    // some providers (including EgoSMS) have no idempotency support.
    try {
      const result = await this.smsProvider.send({
        to: entry.recipient,
        text: entry.body,
        idempotencyKey: entry.id,
      });
      const status =
        result.status === 'sent' ? 'sent' : result.status === 'failed' ? 'failed' : 'unknown';
      if (status === 'sent' && Number.isFinite(result.cost) && result.cost >= 0)
        this.db.run(
          'INSERT OR IGNORE INTO sms_provider_costs VALUES(?,?,?)',
          entry.id,
          result.cost,
          stamp(),
        );
      this.db.run(
        "UPDATE sms_usage SET status=?,provider_id=?,updated_at=? WHERE id=? AND status='sending'",
        status,
        result.id || null,
        stamp(),
        entry.id,
      );
    } catch {
      this.db.run(
        "UPDATE sms_usage SET status='unknown',updated_at=? WHERE id=? AND status='sending'",
        stamp(),
        entry.id,
      );
    }
    return {
      id: entry.id,
      status: this.db.one('SELECT status FROM sms_usage WHERE id=?', entry.id).status,
    };
  }
}
