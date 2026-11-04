import { PasswordInput } from './password-input';
import React, { useEffect, useState } from 'react';
type Row = Record<string, any>;
const ugx = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n || 0);
const day = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
async function api(path: string, body?: Row) {
  const r = await fetch(
    '/api/admin/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  );
  const p = await r.json();
  if (!r.ok) throw Error(p.error || 'Subscription request failed');
  return p;
}
export function SubscriptionTracking() {
  const [data, setData] = useState<Row | null>(null),
    [q, setQ] = useState(''),
    [selected, setSelected] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [key, setKey] = useState(crypto.randomUUID());
  async function load(page = 1) {
    setData(
      await api('subscriptions?' + new URLSearchParams({ q, page: String(page), limit: '10' })),
    );
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(() => load());
  }, []);
  return (
    <section className="panel admin-section" style={{ marginBottom: 24 }}>
      <div className="panel-heading">
        <h2>Landlord subscriptions</h2>
        <strong>{ugx(data?.fees_received_this_month)} received this month</strong>
      </div>
      <p className="muted">
        Track plans, unit allowances, expiry dates and subscription fees received outside Nyumba.
        Unit limits are enforced when adding units. Expiry returns the landlord to Nyumba Free after
        any grace period; saved records, receipts and exports remain available.
      </p>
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
      <form
        className="admin-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => load());
        }}
      >
        <input
          aria-label="Search landlord subscriptions"
          value={q}
          maxLength={100}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search landlord name or email"
        />
        <button className="secondary" disabled={busy}>
          Search
        </button>
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Landlord</th>
              <th>Plan</th>
              <th>Unit allowance</th>
              <th>Coverage</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.items.map((r: Row) => (
              <tr key={r.owner_id}>
                <td>
                  {r.name}
                  <small className="admin-cell-detail">{r.email}</small>
                </td>
                <td>
                  {r.entitlement.name}
                  {r.plan && r.plan !== r.entitlement.name && (
                    <small className="admin-cell-detail">Recorded plan: {r.plan}</small>
                  )}
                </td>
                <td>
                  {r.unit_count} / {r.entitlement.unit_limit ?? 'Unlimited'}
                  {r.entitlement.over_limit ? (
                    <small className="error">Upgrade required to add units</small>
                  ) : null}
                </td>
                <td>
                  {r.start_date || '—'}
                  <br />
                  {r.plan === 'Nyumba Free' ? 'No expiry' : r.end_date || '—'}
                </td>
                <td>{r.subscription_status}</td>
                <td>
                  <button
                    className="secondary"
                    onClick={() => {
                      setSelected(r);
                      setKey(crypto.randomUUID());
                      setNotice('');
                    }}
                  >
                    Manage subscription
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && (
        <div className="admin-pagination">
          <span>
            Landlords: {data.total} · Page {data.page} of {data.pages}
          </span>
          <button
            className="secondary"
            disabled={busy || data.page <= 1}
            onClick={() => void run(() => load(data.page - 1))}
          >
            Previous
          </button>
          <button
            className="secondary"
            disabled={busy || data.page >= data.pages}
            onClick={() => void run(() => load(data.page + 1))}
          >
            Next
          </button>
        </div>
      )}
      {selected && (
        <div className="admin-control-box">
          <h3>{selected.name} · subscription record</h3>
          <form
            className="business-form"
            key={selected.owner_id}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                await api('subscriptions/' + selected.owner_id, { ...fields, request_key: key });
                setNotice(
                  'Subscription saved. Any fee was recorded manually; no money was charged or transferred.',
                );
                setSelected(null);
                await load(data?.page || 1).catch(() =>
                  setNotice(
                    'Subscription saved. Refresh this page to see the updated subscription list.',
                  ),
                );
              });
            }}
          >
            <label>
              Plan
              <select
                name="plan"
                value={
                  selected.planChoice ||
                  (['Nyumba Free', 'Nyumba Plus', 'Nyumba Pro'].includes(selected.plan)
                    ? selected.plan
                    : selected.entitlement.name)
                }
                onChange={(e) => setSelected({ ...selected, planChoice: e.target.value })}
              >
                {['Nyumba Free', 'Nyumba Plus', 'Nyumba Pro'].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <p className="muted">
              Nyumba Free: 5 units. Nyumba Plus: 100 units. Nyumba Pro: no upper unit limit. Paid
              plans are ad-free. Current prices appear in Plans &amp; Billing. Lifetime can only be
              issued through verified purchases in Plans &amp; Billing.
            </p>
            <label>
              Subscription starts
              <input
                name="start_date"
                type="date"
                defaultValue={selected.start_date || day()}
                required
              />
            </label>
            <label>
              Subscription ends (next renewal date)
              <input
                name="end_date"
                type="date"
                defaultValue={selected.end_date === '9999-12-31' ? '' : selected.end_date || ''}
                required={
                  (selected.planChoice || selected.plan || selected.entitlement.name) !==
                  'Nyumba Free'
                }
                disabled={
                  (selected.planChoice || selected.plan || selected.entitlement.name) ===
                  'Nyumba Free'
                }
              />
            </label>
            <label>
              Grace period (days)
              <input
                name="grace_days"
                type="number"
                min={0}
                max={90}
                step={1}
                defaultValue={selected.grace_days ?? 7}
                required
              />
            </label>
            <label>
              Fee already received (UGX; 0 if only changing plan)
              <input
                name="amount"
                type="number"
                min={0}
                max={1e12}
                step={1}
                defaultValue={0}
                required
              />
            </label>
            <label>
              Date fee received
              <input name="paid_on" type="date" defaultValue={day()} max={day()} />
            </label>
            <label>
              Receipt or transfer reference
              <input name="reference" maxLength={200} />
            </label>
            <label>
              Reason / notes
              <textarea name="reason" maxLength={500} required />
            </label>
            <label>
              Current administrator password
              <PasswordInput
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label className="check-field">
              <input type="checkbox" required />I confirm the plan details and that any fee entered
              has already been received.
            </label>
            <button className="primary" disabled={busy}>
              Save subscription record
            </button>
            <button type="button" className="secondary" onClick={() => setSelected(null)}>
              Cancel
            </button>
          </form>
          <h4>Latest subscription history</h4>
          {selected.events.map((e: Row) => {
            let details: Row = {};
            try {
              details = JSON.parse(e.details);
            } catch {}
            return (
              <p key={e.id}>
                {e.created_at.slice(0, 10)} · {details.plan} · {details.start_date}–
                {details.end_date} ·{' '}
                {e.amount ? ugx(e.amount) + ' received on ' + e.paid_on : 'Plan change only'}
              </p>
            );
          })}
        </div>
      )}
    </section>
  );
}
