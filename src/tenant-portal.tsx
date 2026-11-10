import { PasswordInput } from './password-input';
import React, { useEffect, useState } from 'react';
import { Building2, Download, LogOut, ReceiptText, ShieldCheck } from 'lucide-react';
import { displayDate, tenantStatus } from '../shared/display.mjs';
type Row = Record<string, any>;
type Request = (path: string, body?: Row) => Promise<any>;
const money = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n || 0);
export function TenantAccess({
  request,
  onLogin,
}: {
  request: Request;
  onLogin: (u: Row) => void;
}) {
  const [mode, setMode] = useState('password'),
    [setup, setSetup] = useState<Row | null>(null),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <div className="tenant-access">
      <h2>
        {setup
          ? 'Make yourself at home.'
          : mode === 'code'
            ? 'Your rent. Your records.'
            : 'Welcome back.'}
      </h2>
      <p className="muted">
        {setup
          ? `Hello ${setup.tenant_name}. Create a password to finish setting up your private account.`
          : mode === 'code'
            ? 'Enter the private setup code on your first receipt, or ask your landlord for a replacement.'
            : 'Sign in with your full name as recorded by your landlord and your password. Your receipt’s account reference also works.'}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form
        className="business-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          const values = Object.fromEntries(new FormData(e.currentTarget));
          try {
            if (setup) onLogin(await request('tenant/setup/activate', { ...values, code }));
            else if (mode === 'code') setSetup(await request('tenant/setup/check', { code }));
            else onLogin(await request('tenant/login', values));
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {setup ? (
          <>
            <p className="notice">
              After activation, sign in with your full name and password. Keep your account
              reference <strong>{setup.account_ref}</strong> as an alternative.
            </p>
            <label>
              New password
              <PasswordInput
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
            <label>
              Confirm password
              <PasswordInput
                name="confirm_password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
          </>
        ) : mode === 'code' ? (
          <label>
            One-use setup code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              placeholder="NY-…"
              required
              maxLength={40}
            />
          </label>
        ) : (
          <>
            <label>
              Full name or account reference
              <input
                name="identifier"
                placeholder="Your full name"
                autoComplete="username"
                required
                maxLength={200}
              />
            </label>
            <label>
              Phone number (optional)
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder="e.g. 0772 123456"
                maxLength={40}
              />
              <span className="muted small">
                If another tenant has the same name, enter the phone number your landlord recorded,
                or use your account reference.
              </span>
            </label>
            <label>
              Password
              <PasswordInput
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
              />
            </label>
          </>
        )}
        <button className="primary" disabled={busy}>
          {busy
            ? 'Please wait…'
            : setup
              ? 'Create password & sign in'
              : mode === 'code'
                ? 'Continue'
                : 'Sign in'}
        </button>
      </form>
      <p className="muted tenant-security">
        <ShieldCheck size={18} /> Stay signed in on this device while your tenancy with this
        landlord continues. Sign out on a shared phone.
      </p>
      <button
        className="secondary"
        onClick={() => {
          setMode(mode === 'code' ? 'password' : 'code');
          setSetup(null);
          setError('');
        }}
      >
        {mode === 'code'
          ? 'Already activated? Sign in'
          : 'First time or forgotten password? Use a setup code'}
      </button>
      {mode === 'password' && (
        <p className="muted">Forgot your password? Ask your landlord for a replacement code.</p>
      )}
    </div>
  );
}
export function TenantWorkspace({ request, onLogout }: { request: Request; onLogout: () => void }) {
  const [data, setData] = useState<Row | null>(null),
    [page, setPage] = useState(1),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError('');
    try {
      setData(await request('tenant/history?page=' + page));
    } catch (e: any) {
      if (e.status === 401) {
        onLogout();
        return;
      }
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [page]);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
  const status = data ? tenantStatus(data.rentals, day) : '';
  return (
    <div className="tenant-shell">
      <a className="workspace-skip" href="#tenant-content">
        Skip to content
      </a>
      <header className="tenant-topbar">
        <a className="tenant-brand" href="/">
          Nyumba<span>Tenant account</span>
        </a>
        <button
          className="secondary"
          onClick={async () => {
            try {
              await request('logout', {});
              onLogout();
            } catch (e: any) {
              if (e.status === 401) {
                onLogout();
                return;
              }
              setError(e.message);
            }
          }}
        >
          <LogOut size={17} /> Sign out
        </button>
      </header>
      <main className="tenant-main" id="tenant-content" tabIndex={-1}>
        <div className="section-heading">
          <div>
            <span className="eyebrow">YOUR RENT RECORDS</span>
            <h1>Hello{data ? ', ' + data.profile.name : ''}.</h1>
            <p className="muted">Your payment history and receipts, together in one place.</p>
          </div>
          <button className="secondary" disabled={busy} onClick={() => void load()}>
            {busy ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!data && busy && <p role="status">Loading your records…</p>}
        {data && (
          <>
            <section className="panel tenant-section tenant-profile" aria-label="My profile">
              <div className="tenant-profile-heading">
                <span className="tenant-avatar" aria-hidden="true">
                  {data.profile.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((n: string) => n[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <div>
                  <span className="eyebrow">MY PROFILE</span>
                  <h2>{data.profile.name}</h2>
                  <span className={status === 'Current tenant' ? 'badge success' : 'badge'}>
                    {status}
                  </span>
                </div>
              </div>
              <dl className="tenant-profile-details">
                <div>
                  <dt>Full name</dt>
                  <dd>{data.profile.name}</dd>
                </div>
                <div>
                  <dt>Phone number</dt>
                  <dd>{data.profile.phone || 'Not recorded'}</dd>
                </div>
                <div>
                  <dt>Estate</dt>
                  <dd>{data.profile.estate_name}</dd>
                </div>
                <div>
                  <dt>Landlord</dt>
                  <dd>{data.profile.landlord_name}</dd>
                </div>
                <div>
                  <dt>Account reference</dt>
                  <dd>{data.profile.account_ref}</dd>
                </div>
              </dl>
              <p className="muted">
                These details are held by your landlord. Contact them if anything needs updating.
              </p>
            </section>
            <div className="tenant-summary">
              <section className="panel">
                <ReceiptText size={24} />
                <p className="muted">Receipts</p>
                <h2>{data.total}</h2>
              </section>
              <section className="panel">
                <ShieldCheck size={24} />
                <p className="muted">Recorded rent balance</p>
                <h2>{data.recorded_balance ? money(data.recorded_balance) : 'Nil'}</h2>
              </section>
            </div>
            <section className="panel tenant-section">
              <h2>
                <Building2 size={21} /> Your rental history
              </h2>
              {data.rentals.map((r: Row) => (
                <p key={r.id}>
                  <strong>
                    {r.property} · {r.unit}
                  </strong>
                  <br />
                  <span className="muted">
                    From {displayDate(r.start_date)}
                    {r.end_date
                      ? (r.end_date <= day ? ' · Moved out ' : ' · Tenancy ends ') +
                        displayDate(r.end_date)
                      : ''}
                  </span>
                </p>
              ))}
              <p className="muted">Account reference: {data.profile.account_ref}</p>
            </section>
            <section className="panel tenant-section">
              <h2>Receipt history</h2>
              <p className="muted">
                These records show cash received and recorded by your landlord. Contact your
                landlord if a record needs correcting.
              </p>
              {!data.receipts.length && <p>No rent receipts have been recorded yet.</p>}
              <div className="tenant-receipts">
                {data.receipts.map((r: Row) => (
                  <article key={r.id}>
                    <div>
                      <span className="eyebrow">RECEIPT {r.number}</span>
                      <h3>{money(r.amount)}</h3>
                      <p>
                        {r.property} · {r.unit}
                      </p>
                      <p className="muted">
                        Paid {displayDate(r.payment_date)}
                        <br />
                        {r.opening_balance_settlement
                          ? 'Opening arrears settlement'
                          : 'Rent period'}
                        : {displayDate(r.period_start || r.allocations?.[0]?.period_start)} to{' '}
                        {displayDate(r.period_end || r.allocations?.at(-1)?.period_end)}
                        <br />
                        Balance on receipt: {r.remaining ? money(r.remaining) : 'Nil'}
                      </p>
                      {r.correction && (
                        <p className="notice">
                          Corrected original — see the replacement receipt in your history.
                        </p>
                      )}
                    </div>
                    <a className="secondary" href={'/api/receipts/' + r.id + '/pdf'}>
                      <Download size={17} /> Receipt PDF
                    </a>
                  </article>
                ))}
              </div>
              <div className="tenant-pagination">
                <button
                  className="secondary"
                  disabled={page === 1 || busy}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {data.page} of {data.pages}
                </span>
                <button
                  className="secondary"
                  disabled={page >= data.pages || busy}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            </section>
            <p className="muted">{data.message}</p>
          </>
        )}
      </main>
    </div>
  );
}
export function LandlordTenantAccess({ tenant, request }: { tenant: Row; request: Request }) {
  const [status, setStatus] = useState<Row | null>(null),
    [code, setCode] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [open, setOpen] = useState(false);
  async function show() {
    setOpen(!open);
    if (!open) {
      try {
        setStatus(await request('tenants/' + tenant.id + '/access'));
      } catch (e: any) {
        setError(e.message);
      }
    }
  }
  return (
    <div className="tenant-landlord-access">
      <button className="secondary" onClick={() => void show()}>
        Tenant app access
      </button>
      {open && (
        <div className="tenant-access-details">
          <h4>Private tenant access</h4>
          <p className="muted">
            The tenant can view only their own rent records and receipts. The first receipt includes
            a one-use code valid for 7 days.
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
          {status && (
            <>
              <p>
                {status.activated
                  ? 'Account activated'
                  : status.has_rent_receipt
                    ? 'Ready for account setup'
                    : 'Record the first rent payment to enable access.'}
                {status.account_ref && (
                  <>
                    {' '}
                    · <strong>{status.account_ref}</strong>
                  </>
                )}
              </p>
              {!status.active_tenancy && (
                <p className="notice">
                  {status.portal_until
                    ? `Portal access remains available until ${status.portal_until}.`
                    : 'Portal access has ended. Contact your landlord for saved records.'}
                </p>
              )}
              {status.portal_access && status.has_rent_receipt && status.available && (
                <form
                  className="business-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    setBusy(true);
                    setError('');
                    try {
                      setCode(
                        await request(
                          'tenants/' + tenant.id + '/access',
                          Object.fromEntries(new FormData(form)),
                        ),
                      );
                      form.reset();
                    } catch (e: any) {
                      setError(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <p className="muted">
                    A replacement invalidates the previous code. When redeemed, it replaces the
                    tenant password and signs out their other devices.
                  </p>
                  <label>
                    Your landlord password
                    <PasswordInput
                      type="password"
                      name="password"
                      required
                      autoComplete="current-password"
                      maxLength={128}
                    />
                  </label>
                  <button className="secondary" disabled={busy}>
                    {busy ? 'Preparing…' : 'Generate replacement code'}
                  </button>
                </form>
              )}
              {!status.available && (
                <p className="notice">Tenant setup is temporarily unavailable.</p>
              )}
            </>
          )}
          {code && (
            <div className="notice">
              <p>
                Account: <strong>{code.account_ref}</strong>
              </p>
              <p>
                Private one-use code: <strong className="tenant-code">{code.code}</strong>
              </p>
              <p>Expires {code.expires_at.slice(0, 10)}. Share privately with this tenant.</p>
              <button
                className="secondary"
                onClick={async () => {
                  const text = `Nyumba tenant access\nOpen ${window.location.origin} and choose Tenant.\nAccount: ${code.account_ref}\nOne-use code: ${code.code}\nExpires ${code.expires_at.slice(0, 10)}. Create your password after entering this code. Keep it private.`;
                  try {
                    if (navigator.share)
                      await navigator.share({ title: 'Nyumba tenant access', text });
                    else {
                      await navigator.clipboard.writeText(text);
                      setNotice('Access details copied. Send them privately to the tenant.');
                    }
                  } catch {
                    setError(
                      'Sharing was cancelled or unavailable. Copy the displayed code privately.',
                    );
                  }
                }}
              >
                Share access details
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
