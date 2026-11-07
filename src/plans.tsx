import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, ShieldCheck, MessageSquare, ReceiptText } from 'lucide-react';
import { PlanCards } from './plan-cards';
type Row = Record<string, any>;
const money = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n);
async function billing(path = '', body?: Row) {
  const r = await fetch(
    '/api/billing' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Unable to load billing');
  return data;
}
export function PlansBilling({
  onUpdated,
  tenants = [],
}: {
  onUpdated: () => Promise<any>;
  tenants?: Row[];
}) {
  const [data, setData] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [sample, setSample] = useState(false),
    [choice, setChoice] = useState<Row | null>(null),
    [cycle, setCycle] = useState('monthly'),
    [key, setKey] = useState(crypto.randomUUID()),
    [tab, setTab] = useState('current');
  async function load() {
    setData(await billing());
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(load);
  }, []);
  const access = data?.entitlement,
    sms = data?.sms;
  const active = data?.checkouts.find(
    (c: Row) => c.status === 'reserved' && c.expires_at > Date.now(),
  );
  function choose(p: Row, kind: string) {
    setTab('plans');
    setChoice({ ...p, kind });
    setKey(crypto.randomUUID());
    setNotice('');
  }
  return (
    <div className="billing-page">
      <div className="panel-heading">
        <p className="muted">Your software plan, SMS credits and purchase records.</p>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await load();
              await onUpdated();
            })
          }
        >
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {!data ? (
        <p role="status">Loading Plans &amp; Billing…</p>
      ) : (
        <>
          <nav className="billing-tabs" aria-label="Billing sections">
            {[
              ['current', 'Current plan'],
              ['plans', 'Explore plans'],
              ['sms', 'SMS credits'],
              ['history', 'Billing history'],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={tab === id}
                onClick={() => {
                  setTab(id);
                  setError('');
                }}
              >
                {label}
                {id === 'plans' && active && (
                  <span className="billing-pending-dot" aria-label="Pending checkout" />
                )}
              </button>
            ))}
          </nav>
          <section
            className="panel billing-section billing-current"
            hidden={tab !== 'current'}
            aria-labelledby="current-plan"
          >
            <span className="eyebrow">CURRENT PLAN</span>
            <div className="panel-heading">
              <h2 id="current-plan">{access.name}</h2>
              <span className="badge success">
                {access.status === 'free'
                  ? 'Active'
                  : access.in_grace
                    ? 'Renewal grace period'
                    : 'Active'}
              </span>
            </div>
            <div className="billing-facts">
              <div>
                <span>Rental units</span>
                <strong>
                  {access.units_used} / {access.unit_limit ?? 'Unlimited'}
                </strong>
              </div>
              <div>
                <span>Monthly SMS allowance</span>
                <strong>{sms.monthly_allowance}</strong>
              </div>
              <div>
                <span>Included SMS remaining</span>
                <strong>{sms.included_remaining}</strong>
              </div>
              <div>
                <span>Purchased SMS balance</span>
                <strong>{sms.purchased_balance}</strong>
              </div>
            </div>
            {access.name === 'Nyumba Lifetime' ? (
              <>
                <p>No subscription renewal required.</p>
                {access.founding_customer && (
                  <p className="badge success">
                    <ShieldCheck size={15} /> Founding Customer
                  </p>
                )}
                {data.history
                  .filter((t: Row) => t.checkout_id === access.purchase_checkout)
                  .map((t: Row) => (
                    <p key={t.id}>
                      <a className="link" href={'/api/receipts/purchase-' + t.receipt_id + '/pdf'}>
                        Download original Lifetime purchase receipt
                      </a>
                    </p>
                  ))}
              </>
            ) : (
              <p className="muted">
                {access.subscription_end
                  ? 'Renewal date: ' + access.subscription_end
                  : 'Nyumba Free has no renewal date.'}
              </p>
            )}
            {access.over_limit && (
              <p className="notice">
                Your active units exceed this plan’s allowance. Saved records remain available.
                Upgrade or archive unused units before adding more.
              </p>
            )}
            <button className="primary" onClick={() => setTab('plans')}>
              Explore plans
            </button>
          </section>
          <section
            className="panel billing-section billing-explore"
            hidden={tab !== 'plans'}
            id="explore-nyumba-plans"
          >
            <span className="eyebrow">EXPLORE PLANS</span>
            <h2>Choose your Nyumba plan.</h2>
            <div className="billing-plan-toolbar">
              <p className="muted">Choose the space and flexibility your rentals need.</p>
              <div className="cycle-switch" aria-label="Billing period">
                {['monthly', 'annual'].map((value) => (
                  <button
                    key={value}
                    aria-pressed={cycle === value}
                    onClick={() => setCycle(value)}
                  >
                    {value === 'monthly' ? 'Monthly' : 'Annually'}
                  </button>
                ))}
              </div>
            </div>
            <PlanCards
              plans={access.plans}
              cycle={cycle}
              founding={data.founding}
              standardPrice={data.lifetime_standard_price}
              currentPlan={access.name}
              onChoose={choose}
              disabled={busy || !!active}
              preview={data.checkout_mode === 'test'}
            />
            {data.checkout_mode === 'test' && (
              <p className="notice">
                Online billing is not connected yet. Checkout previews do not charge money or
                activate real plans. Current administrator-managed subscriptions remain valid.
              </p>
            )}
            {choice && !active && (
              <form
                className="business-form billing-checkout"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await billing('/checkouts', {
                      kind: choice.kind,
                      package: choice.name,
                      cycle: choice.kind === 'subscription' ? cycle : null,
                      accept_terms: true,
                      terms_version: data.terms_version,
                      request_key: key,
                    });
                    setChoice(null);
                    await load();
                  });
                }}
              >
                <h3>
                  {choice.name} · {data.checkout_mode === 'test' ? 'Test checkout' : 'Checkout'}
                </h3>
                <p>
                  Total payable:{' '}
                  <strong>
                    {money(
                      choice.kind === 'lifetime'
                        ? data.founding.remaining > 0
                          ? choice.one_time_price
                          : data.lifetime_standard_price
                        : choice.kind === 'sms'
                          ? choice.price
                          : cycle === 'annual'
                            ? choice.annual_price
                            : choice.monthly_price,
                    )}
                  </strong>
                </p>
                <p>
                  {choice.kind === 'lifetime'
                    ? 'One-time software purchase. No recurring renewal. Optional SMS top-ups are separate. The founding price applies only while a slot is reserved.'
                    : choice.kind === 'sms'
                      ? `${choice.credits} purchased SMS credits. These remain separate from your monthly allowance.`
                      : `${cycle === 'annual' ? 'Annual' : 'Monthly'} software subscription. No automatic charging is enabled.`}
                </p>
                <p>
                  Payment methods:{' '}
                  {data.payment_methods.length
                    ? data.payment_methods.join(', ')
                    : 'Not connected — test preview only'}
                </p>
                <p className="muted">
                  Checkouts reserve availability for 15 minutes. Access is activated only after the
                  server verifies payment. Late or disputed payments require reconciliation. Unused
                  monthly SMS do not roll over. Purchased SMS are separate; third-party SMS delivery
                  requires a configured provider.
                </p>
                <label className="check-field">
                  <input type="checkbox" required /> I accept these purchase terms (
                  {data.terms_version}) and understand{' '}
                  {data.checkout_mode === 'test'
                    ? 'this is a test without a real charge.'
                    : 'the stated price and billing period.'}
                </label>
                <div className="offline-actions">
                  <button className="primary" disabled={busy}>
                    {data.checkout_mode === 'test'
                      ? 'Create test checkout'
                      : 'Continue to checkout'}
                  </button>
                  <button type="button" className="secondary" onClick={() => setChoice(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {active && (
              <div className="billing-checkout">
                <h3>
                  {active.package} ·{' '}
                  {active.mode === 'test' ? 'Test reservation' : 'Pending payment'}
                </h3>
                <p>
                  {money(active.amount)} · {active.currency} ·{' '}
                  {active.founding ? 'Founding allocation · ' : ''}Expires{' '}
                  {new Date(active.expires_at).toLocaleTimeString()}
                </p>
                <p className="muted">Reference: {active.id}</p>
                {active.mode === 'test' ? (
                  <p>No real money has been paid. Test results never activate a real license.</p>
                ) : (
                  <p>
                    Payment reference:{' '}
                    {active.provider_reference ||
                      'Preparing payment instructions. Refresh to check status.'}
                  </p>
                )}
                <div className="offline-actions">
                  {data.test_actions_enabled &&
                    ['paid', 'failed'].map((status) => (
                      <button
                        key={status}
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await billing('/checkouts/' + active.id + '/test-result', { status });
                            setNotice('Test result saved. Your real plan has not changed.');
                            await load();
                          })
                        }
                      >
                        Test {status === 'paid' ? 'verified success' : 'failure'}
                      </button>
                    ))}
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await billing('/checkouts/' + active.id + '/cancel', {});
                        await load();
                      })
                    }
                  >
                    Cancel reservation
                  </button>
                </div>
              </div>
            )}
            {data.checkouts.some((c: Row) => c.status === 'review_required') && (
              <p className="notice">
                A payment needs administrator reconciliation. No additional license has been issued.
                Contact support with the checkout reference in your billing history.
              </p>
            )}
          </section>
          <section className="panel billing-section" hidden={tab !== 'sms'}>
            <span className="eyebrow">SMS CREDITS</span>
            <h2>
              <MessageSquare size={20} /> Rent reminders
            </h2>
            <SmsBalance sms={sms} />
            {sms.purchased_debt > 0 && (
              <p className="error">
                Refunded credits were already used. Contact support before sending more SMS.
              </p>
            )}
            {!sms.provider_available && (
              <p className="notice">
                SMS delivery is not connected yet. No SMS credits will be deducted until sending is
                available.
              </p>
            )}
            {sms.provider_available && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await billing('/sms/connection');
                    setNotice(
                      result.status === 'ok'
                        ? 'SMS connection check: connected. No SMS was sent.'
                        : `SMS connection check: ${result.reason || result.status}${result.http_status ? ' (HTTP ' + result.http_status + ')' : ''}. No SMS was sent.`,
                    );
                  })
                }
              >
                Check SMS connection
              </button>
            )}
            {sms.provider_available && (
              <form
                className="business-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    tenant_id = new FormData(form).get('tenant_id');
                  void run(async () => {
                    const result = await billing('/sms/reminders', {
                      tenant_id,
                      sample,
                      request_key:
                        form.dataset.requestKey || (form.dataset.requestKey = crypto.randomUUID()),
                    });
                    setNotice(
                      result.status === 'sent'
                        ? 'Your SMS was accepted by the SMS provider. This does not confirm delivery to the phone.'
                        : result.status === 'failed'
                          ? 'The SMS was not accepted. Your SMS credits remain available.'
                          : 'The SMS outcome is awaiting confirmation. Do not send it again; contact support if it remains unresolved.',
                    );
                    if (['sent', 'failed'].includes(result.status)) delete form.dataset.requestKey;
                    await load();
                  });
                }}
              >
                <label>
                  Tenant name
                  <select
                    name="tenant_id"
                    required
                    onChange={(e) => {
                      delete e.currentTarget.form!.dataset.requestKey;
                    }}
                  >
                    <option value="">Choose tenant</option>
                    {tenants
                      .filter((t) => !t.lifecycle || t.lifecycle === 'active')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={sample}
                    onChange={(e) => {
                      setSample(e.target.checked);
                      delete e.currentTarget.form!.dataset.requestKey;
                    }}
                  />{' '}
                  Send a sample SMS (no rent demand)
                </label>
                <label className="check-field">
                  <input type="checkbox" required />{' '}
                  {sample
                    ? 'Send this tenant a clearly labelled sample message. No payment is requested.'
                    : 'Send this tenant a reminder with their name and rent due.'}{' '}
                  Each SMS segment uses one available credit.
                </label>
                <button
                  className="primary"
                  disabled={busy || !!sms.purchased_debt || !sms.total_available}
                >
                  {sample ? 'Send sample SMS' : 'Send reminder'}
                </button>
              </form>
            )}
            {data.sms_packages
              .filter((p: Row) => p.active)
              .map((p: Row) => (
                <div className="billing-topup" key={p.id}>
                  <strong>
                    {p.name} · {p.credits} SMS · {money(p.price)}
                  </strong>
                  <button
                    className="secondary"
                    disabled={busy || !!active || data.checkout_mode !== 'live'}
                    onClick={() => choose({ ...p, name: p.id }, 'sms')}
                  >
                    Purchase
                  </button>
                </div>
              ))}
            {data.checkout_mode !== 'live' && (
              <p className="notice">
                Payments are not connected. SMS purchases are currently unavailable; no money will
                be charged or credits added.
              </p>
            )}
            {!data.sms_packages.some((p: Row) => p.active) && (
              <p>SMS top-up prices will be announced. Purchases are not available yet.</p>
            )}
            <h3>SMS history</h3>
            <p className="muted">
              Long messages use one credit per SMS segment. Unconfirmed sends reserve credits until
              their outcome is known; only accepted messages count as used.
            </p>
            {!sms.history.length ? (
              <p className="muted">No SMS usage yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Recipient</th>
                      <th>Credit used</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sms.history.map((s: Row) => (
                      <tr key={s.id}>
                        <td>{s.created_at.slice(0, 10)}</td>
                        <td>{s.recipient}</td>
                        <td>
                          {s.status === 'failed'
                            ? 'Released'
                            : `${s.included} included · ${s.purchased} purchased`}
                        </td>
                        <td>{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>Purchased credit history</h3>
            {!sms.credits.length ? (
              <p className="muted">No SMS credits purchased yet.</p>
            ) : (
              sms.credits.map((c: Row) => (
                <p key={c.id}>
                  {c.created_at.slice(0, 10)} · {c.credits} SMS · {c.status}
                </p>
              ))
            )}
            <h3>Recent credit transactions</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Transaction</th>
                    <th>Credits</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {sms.transactions.map((t: Row) => (
                    <tr key={t.id}>
                      <td>{t.created_at.slice(0, 10)}</td>
                      <td>{t.type}</td>
                      <td>{t.credits ?? '—'}</td>
                      <td>{t.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel billing-section" hidden={tab !== 'history'}>
            <span className="eyebrow">BILLING HISTORY</span>
            <h2>
              <ReceiptText size={20} /> Software purchases
            </h2>
            <p className="muted">
              These purchases are separate from tenants’ rent records and receipts.
            </p>
            {!data.history.length ? (
              <p>No software purchases recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date / package</th>
                      <th>Amount</th>
                      <th>Reference</th>
                      <th>Status / period</th>
                      <th>Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((t: Row) => (
                      <tr key={t.id}>
                        <td>
                          {t.created_at.slice(0, 10)}
                          <small className="subtext">
                            {t.package}
                            {t.mode === 'test' ? ' · TEST' : ''}
                          </small>
                        </td>
                        <td>{money(t.amount)}</td>
                        <td className="billing-reference">{t.transaction_id}</td>
                        <td>
                          {t.status.replaceAll('_', ' ')}
                          {t.period_start && (
                            <small className="subtext">
                              {t.period_start} to {t.period_end}
                            </small>
                          )}
                        </td>
                        <td>
                          {t.receipt_id && (
                            <a
                              className="link"
                              href={'/api/receipts/purchase-' + t.receipt_id + '/pdf'}
                            >
                              <Download size={16} /> PDF
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <details>
              <summary>Checkout history</summary>
              {data.checkouts.map((c: Row) => (
                <p key={c.id}>
                  {c.created_at.slice(0, 10)} · {c.package} · {money(c.amount)} · {c.status}{' '}
                  {c.mode === 'test' ? '(test)' : ''}
                  <small className="subtext">{c.id}</small>
                </p>
              ))}
            </details>
          </section>
        </>
      )}
    </div>
  );
}

function SmsBalance({ sms }: { sms: Row }) {
  return (
    <>
      <div className="billing-facts">
        <div>
          <span>Total available</span>
          <strong>{sms.total_available} SMS</strong>
        </div>
        <div>
          <span>Monthly allowance</span>
          <strong>{sms.monthly_allowance}</strong>
        </div>
        <div>
          <span>Used this cycle</span>
          <strong>{sms.monthly_used}</strong>
        </div>
        <div>
          <span>Monthly remaining</span>
          <strong>{sms.included_remaining}</strong>
        </div>
        <div>
          <span>Purchased remaining</span>
          <strong>{sms.purchased_balance}</strong>
        </div>
        <div>
          <span>Next reset</span>
          <strong>{sms.cycle_ends}</strong>
        </div>
      </div>
      <progress
        aria-label="Monthly included SMS usage"
        max={sms.monthly_allowance || 1}
        value={Math.min(sms.included_used, sms.monthly_allowance)}
        style={{ width: '100%', accentColor: 'var(--teal, #0c7874)' }}
      />
      <p className="muted">
        Monthly credits follow your billing date and expire at the next reset. Purchased credits do
        not expire. Monthly credits are used first.
      </p>
      {sms.reserved > 0 && (
        <p className="notice">{sms.reserved} credits reserved for unconfirmed sends.</p>
      )}
      {sms.total_available === 0 ? (
        <p className="error" role="status">
          No SMS credits available. Add credits to send reminders.
        </p>
      ) : sms.monthly_allowance > 0 && sms.included_remaining <= 5 ? (
        <p className="notice" role="status">
          Only {sms.included_remaining} included SMS credits remain this cycle.
        </p>
      ) : null}
    </>
  );
}

export function DashboardSms({ onManage }: { onManage: () => void }) {
  const [sms, setSms] = useState<Row | null>(null);
  useEffect(() => {
    let active = true;
    billing('/sms')
      .then((data) => {
        if (active) setSms(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!sms) return null;
  return (
    <section className="panel billing-section" aria-label="SMS credits">
      <div className="panel-heading">
        <h2>
          <MessageSquare size={20} /> SMS Credits
        </h2>
        <button className="link" onClick={onManage}>
          Manage credits
        </button>
      </div>
      <SmsBalance sms={sms} />
    </section>
  );
}
export function SponsorPlacement({ subscription }: { subscription: any }) {
  const ad =
    subscription?.ads_active && subscription?.ads_eligible ? subscription.advertisement : null;
  return ad ? (
    <aside className="panel sponsor-placement" aria-label="Sponsored">
      <span className="eyebrow">SPONSORED</span>
      <h3>{ad.title}</h3>
      <p>{ad.text}</p>
      <a href={ad.url} target="_blank" rel="noopener noreferrer sponsored">
        Learn more
      </a>
    </aside>
  ) : null;
}
