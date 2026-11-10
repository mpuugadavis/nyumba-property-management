import { PasswordInput } from './password-input';
import React, { useEffect, useRef, useState } from 'react';
import { AdminOfflineRecovery, AdminRecoverySettings } from './admin-recovery';
import { SubscriptionTracking } from './subscriptions';
import { StorageUsage } from './storage';
import {
  ShieldCheck,
  RefreshCw,
  Users,
  Building2,
  Activity,
  HardDrive,
  Search,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
} from 'lucide-react';
type Row = Record<string, any>;
async function request(path: string, body?: Row) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const data = await r
    .json()
    .catch(() => ({ error: 'The server response could not be read. Please retry.' }));
  if (!r.ok)
    throw Object.assign(new Error(data.error || 'Unable to load system monitoring'), {
      status: r.status,
      code: data.code,
    });
  return data;
}
const number = (value: number) => new Intl.NumberFormat('en-UG').format(value || 0);
const date = (value?: string) =>
  value ? new Date(value).toLocaleString('en-UG', { timeZone: 'Africa/Kampala' }) : 'Not recorded';
const size = (bytes?: number) =>
  typeof bytes !== 'number'
    ? 'Not configured'
    : bytes >= 1073741824
      ? `${(bytes / 1073741824).toFixed(1)} GB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
const actionNames: Row = {
  suspend: 'Suspend account',
  reactivate: 'Reactivate account',
  revoke_sessions: 'Sign out all sessions',
};

function LandlordDirectory({
  onExpired,
  onChanged,
}: {
  onExpired: () => void;
  onChanged: () => Promise<void>;
}) {
  const [directory, setDirectory] = useState<Row | null>(null),
    [q, setQ] = useState(''),
    [filter, setFilter] = useState('all'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [selection, setSelection] = useState<Row | null>(null),
    [reason, setReason] = useState(''),
    [password, setPassword] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  async function load(page = 1) {
    setBusy(true);
    setError('');
    try {
      setDirectory(
        await request(
          `admin/landlords?${new URLSearchParams({ q, status: filter, page: String(page), limit: '20' })}`,
        ),
      );
    } catch (e: any) {
      setError(e.message);
      if (e.status === 401 || e.code === 'admin_verification_required') onExpired();
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (selection) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selection]);
  function select(account: Row, action: string) {
    setSelection({ account, action });
    setPassword('');
    setReason('');
    setConfirmed(false);
    setNotice('');
    setError('');
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!selection || !confirmed) return;
    setBusy(true);
    setError('');
    try {
      await request(`admin/landlords/${encodeURIComponent(selection.account.id)}/action`, {
        action: selection.action,
        reason,
        password,
      });
      setNotice(
        `${actionNames[selection.action]} completed for ${selection.account.name}. The reason is recorded in the audit trail.`,
      );
      setSelection(null);
      await load(directory?.page || 1);
      await onChanged();
    } catch (e: any) {
      setError(e.message);
      if (e.code === 'admin_verification_required') onExpired();
    } finally {
      setPassword('');
      setBusy(false);
    }
  }
  return (
    <section className="panel admin-section admin-directory">
      <div className="panel-heading">
        <div>
          <h2>Landlord accounts</h2>
          <p className="muted">Find accounts, review usage and manage access.</p>
        </div>
        <span className="admin-count">
          {directory ? `${number(directory.total)} matching accounts` : 'Loading accounts…'}
        </span>
      </div>
      <form
        className="admin-search"
        onSubmit={(e) => {
          e.preventDefault();
          setSelection(null);
          void load();
        }}
      >
        <label className="admin-search-field">
          <span>Search landlords</span>
          <div>
            <Search size={17} />
            <input
              type="search"
              value={q}
              maxLength={100}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, email or estate"
            />
          </div>
        </label>
        <label>
          <span>Account status</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All accounts</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
        <button className="secondary" disabled={busy}>
          Search
        </button>
      </form>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Landlord</th>
              <th>Status</th>
              <th>Usage</th>
              <th>Sessions</th>
              <th>Manage access</th>
            </tr>
          </thead>
          <tbody>
            {directory?.items.map((account: Row) => (
              <tr key={account.id}>
                <td>
                  <strong>{account.name}</strong>
                  <small className="admin-cell-detail">{account.estate_name}</small>
                  <small className="admin-cell-detail">{account.email}</small>
                  <small className="admin-cell-detail">
                    Joined{' '}
                    {new Date(account.created_at).toLocaleDateString('en-UG', {
                      timeZone: 'Africa/Kampala',
                    })}
                  </small>
                </td>
                <td>
                  <span
                    className={`admin-badge ${account.status === 'suspended' ? 'warning' : ''}`}
                  >
                    {account.status === 'suspended' ? 'Suspended' : 'Active'}
                  </span>
                  {!account.email_verified && (
                    <small className="admin-cell-detail">Email not verified</small>
                  )}
                  {account.suspension_reason && (
                    <small className="admin-cell-detail">{account.suspension_reason}</small>
                  )}
                </td>
                <td>
                  Properties: {number(account.property_count)}
                  <small className="admin-cell-detail">
                    Tenant records: {number(account.tenant_count)}
                  </small>
                  <small className="admin-cell-detail">
                    Receipts: {number(account.receipt_count)}
                  </small>
                </td>
                <td>{number(account.active_sessions)}</td>
                <td>
                  {account.protected || account.is_admin || account.is_self ? (
                    <span className="muted">
                      <ShieldCheck size={15} /> Protected administrator
                    </span>
                  ) : (
                    <div className="admin-row-actions">
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          select(account, account.status === 'suspended' ? 'reactivate' : 'suspend')
                        }
                      >
                        {account.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                      </button>
                      <button
                        className="secondary"
                        disabled={busy || !account.active_sessions}
                        onClick={() => select(account, 'revoke_sessions')}
                      >
                        Sign out sessions
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {directory?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No landlord accounts match this search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {directory && (
        <div className="admin-pagination">
          <span className="muted">
            Page {directory.page} of {Math.max(1, directory.pages)}
          </span>
          <div>
            <button
              className="secondary"
              disabled={busy || directory.page <= 1}
              onClick={() => void load(directory.page - 1)}
            >
              <ChevronLeft size={16} /> Previous
            </button>
            <button
              className="secondary"
              disabled={busy || directory.page >= directory.pages}
              onClick={() => void load(directory.page + 1)}
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
      {selection && (
        <div className="admin-confirm" ref={formRef}>
          <h3 id="admin-action-title">
            {actionNames[selection.action]}: {selection.account.name}
          </h3>
          <p>
            {selection.action === 'suspend'
              ? 'This blocks sign-in and ends existing sessions until the account is reactivated. The landlord’s records are retained.'
              : selection.action === 'reactivate'
                ? 'This allows the landlord to sign in again. Previous sessions stay signed out.'
                : 'This signs the landlord out on all devices. They can sign in again using their password.'}
          </p>
          <form onSubmit={submit} aria-labelledby="admin-action-title">
            <label>
              Reason
              <textarea
                value={reason}
                minLength={5}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                required
                placeholder="Explain why this action is needed"
              />
            </label>
            <label>
              Your administrator password
              <PasswordInput
                type="password"
                autoComplete="current-password"
                value={password}
                maxLength={128}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <label className="admin-confirm-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                required
              />
              <span>I confirm this action for {selection.account.email}.</span>
            </label>
            <div className="admin-row-actions">
              <button
                className="primary"
                disabled={busy || !confirmed || reason.trim().length < 5 || !password}
              >
                {busy ? 'Saving…' : actionNames[selection.action]}
              </button>
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelection(null);
                  setPassword('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
function AdminSms() {
  const [data, setData] = useState<Row | null>(null),
    [fees, setFees] = useState(''),
    [infrastructure, setInfrastructure] = useState(''),
    [cost, setCost] = useState('35'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError('');
    try {
      setData(await request('admin/sms?unit_cost=' + encodeURIComponent(cost)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const cash = (value: number) => 'UGX ' + number(value);
  return (
    <section id="admin-sms" className="panel admin-section">
      <div className="panel-heading">
        <div>
          <h2>SMS demand & margins</h2>
          <p className="muted">System-wide capacity planning and supplier wallet monitoring.</p>
        </div>
      </div>
      <form
        className="business-form"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Estimated supplier cost per SMS (UGX)
          <input
            type="number"
            min="0.01"
            max="100000"
            step="0.01"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            required
          />
        </label>
        <button className="secondary" disabled={busy}>
          {busy ? 'Checking…' : 'Calculate & refresh'}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <div className="billing-facts">
            <div>
              <span>Recommended SMS capacity</span>
              <strong>{number(data.capacity_target)} SMS</strong>
            </div>
            <div>
              <span>Estimated funding budget</span>
              <strong>{cash(data.estimated_wallet_budget)}</strong>
            </div>
            <div>
              <span>Monthly included commitments</span>
              <strong>{number(data.monthly_allowance)} SMS</strong>
            </div>
            <div>
              <span>Purchased credits still owed</span>
              <strong>{number(data.purchased_remaining)} SMS</strong>
            </div>
            <div>
              <span>Accepted in last 30 days</span>
              <strong>{number(data.accepted_last30)} SMS</strong>
            </div>
            <div>
              <span>Usage forecast for next 30 days</span>
              <strong>{number(data.forecast_next30)} SMS</strong>
            </div>
          </div>
          <p className="muted">
            {number(data.active_landlords)} active landlord{' '}
            {data.active_landlords === 1 ? 'account' : 'accounts'} · {number(data.current_tenants)}{' '}
            current tenant assignments · {number(data.reserved)} reserved credits.
          </p>
          <p className="muted">
            The target covers the larger of monthly allowances or recent usage projected over 30
            days, plus outstanding purchased credits and their pending sends, with a 20% buffer. It
            is a capacity estimate, not a purchase order. The budget is before subtracting your
            existing supplier wallet. Confirm the current supplier rate before funding.
          </p>
          <p>
            <strong>EgoSMS wallet: </strong>
            {data.wallet.status === 'ok'
              ? number(data.wallet.balance)
              : data.wallet.status === 'rejected'
                ? 'Connection rejected—check API credentials'
                : data.wallet.status === 'not_configured'
                  ? 'Not configured'
                  : 'Unable to check right now'}
          </p>
          {data.wallet.status === 'ok' && (
            <p className="muted">
              Balance as reported by EgoSMS. Confirm its currency/units in your EgoSMS account
              before comparing it with the estimated UGX budget. Checked{' '}
              {date(data.wallet.checked_at)}.
            </p>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Package</th>
                  <th>SMS</th>
                  <th>Customer price</th>
                  <th>Estimated SMS cost</th>
                  <th>Margin before fees</th>
                </tr>
              </thead>
              <tbody>
                {data.packages.map((p: Row) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{number(p.credits)}</td>
                    <td>{cash(p.price)}</td>
                    <td>{cash(p.estimated_supplier_cost)}</td>
                    <td className={p.estimated_margin < 0 ? 'error' : ''}>
                      {cash(p.estimated_margin)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Verified top-up sales: <strong>{cash(data.verified_topup_revenue)}</strong> · Estimated
            sales margin before fees: <strong>{cash(data.estimated_sales_margin)}</strong>
          </p>
          <p className="notice">
            {data.payments_connected
              ? 'Customer payment processing is connected.'
              : 'Customer payments are not connected.'}{' '}
            Automatic EgoSMS funding and margin payouts are not connected. No money is transferred
            by this calculation. Margins exclude payment fees, taxes and other costs.
          </p>
          {data.lifetime && (
            <details>
              <summary>Lifetime sustainability planning</summary>
              <p>
                {data.lifetime.issued} founding purchases · {data.lifetime.remaining} of 30 places
                available · Verified Lifetime revenue:{' '}
                <strong>{cash(data.lifetime.revenue)}</strong>
              </p>
              <label>
                Recorded processing fees for these sales (UGX)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={fees}
                  onChange={(e) => setFees(e.target.value)}
                />
              </label>
              <label>
                Estimated monthly infrastructure expenses (UGX)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={infrastructure}
                  onChange={(e) => setInfrastructure(e.target.value)}
                />
              </label>
              <p>
                {fees !== '' && Number(fees) >= 0
                  ? `Estimated net sale proceeds: ${cash(Math.max(0, data.lifetime.revenue - Number(fees)))}. ${data.lifetime.reserve_percent}% maintenance reserve: ${cash(Math.floor((Math.max(0, data.lifetime.revenue - Number(fees)) * data.lifetime.reserve_percent) / 100))}.`
                  : 'Enter processing fees to calculate net proceeds and the maintenance reserve. Unknown fees are not assumed to be zero.'}
              </p>
              <p>
                Monthly infrastructure estimate:{' '}
                {infrastructure !== '' ? cash(Number(infrastructure)) : 'Not recorded'}. Planning
                only; no funds are moved.
              </p>
              <p>
                Recorded supplier charges: {number(data.provider_costs?.units)} provider wallet
                units across {number(data.provider_costs?.recorded)} messages. Earlier messages
                without a recorded charge remain unknown; these figures are not a full supplier
                invoice.
              </p>
            </details>
          )}
          <a className="secondary" href="https://comms.egosms.co/" target="_blank" rel="noreferrer">
            Open EgoSMS to fund wallet
          </a>
        </>
      )}
    </section>
  );
}

export function AdminDashboard({ onSessionExpired }: { onSessionExpired?: () => void } = {}) {
  const [status, setStatus] = useState<Row | null>(null),
    [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [code, setCode] = useState(''),
    [busy, setBusy] = useState(false);
  const [health, setHealth] = useState('Checking');
  const [backupConfirm, setBackupConfirm] = useState(false),
    [backupPassword, setBackupPassword] = useState('');
  async function refresh() {
    const next = await request('admin/overview');
    setData(next);
    try {
      const r = await fetch('/api/ready');
      setHealth(r.ok ? 'Available' : 'Needs attention');
    } catch {
      setHealth('Unreachable');
    }
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e: any) {
      setError(e.message);
      if (e.code === 'session_required') {
        onSessionExpired?.();
        return;
      }
      if (e.status === 401 || e.code === 'admin_verification_required') {
        setData(null);
        setStatus((current) => (current ? { ...current, verified: false } : null));
        setBackupPassword('');
        setBackupConfirm(false);
      }
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(async () => {
      const s = await request('admin/status');
      setStatus(s);
      if (s.verified) await refresh();
    });
  }, []);
  const n = (value: number) => new Intl.NumberFormat('en-UG').format(value || 0);
  const backup = data?.backups || {};
  const backupLabel =
    (
      {
        ok: 'Protected',
        healthy: 'Protected',
        complete: 'Backup complete',
        completed: 'Backup complete',
        running: 'Backup in progress',
        pending: 'Setup pending',
        not_active: 'Setup pending',
        unconfigured: 'Setup pending',
        failed: 'Needs attention',
        error: 'Needs attention',
        stale: 'Backup overdue',
      } as Row
    )[backup.status] || String(backup.status || 'Unknown').replaceAll('_', ' ');
  const storageRatio = data?.documents?.limit_bytes
    ? data.documents.bytes / data.documents.limit_bytes
    : 0;
  const alerts: string[] = [];
  if (data && data.metrics.errors > 0)
    alerts.push(
      `${n(data.metrics.errors)} server errors were recorded in the monitoring window. Review service health and recent changes.`,
    );
  if (data && data.metrics.failures >= 10)
    alerts.push(
      `${n(data.metrics.failures)} failed sign-in requests were recorded. Review unusual account activity.`,
    );
  if (storageRatio >= 0.8)
    alerts.push(
      `Private document storage is ${Math.round(storageRatio * 100)}% full. Review capacity before more uploads.`,
    );
  if (['failed', 'error', 'stale'].includes(backup.status))
    alerts.push('Backup protection needs attention. Check the most recent result below.');
  function downloadSummary() {
    if (!data) return;
    const rows = [
      ['Nyumba system summary', 'Value'],
      ['Generated at', data.generated_at],
      ['Landlord accounts', data.landlords],
      ['Active landlord sessions', data.active_landlords],
      ['Properties', data.properties],
      ['Tenant records', data.tenant_records],
      ['Receipts', data.receipts],
      ['Document bytes', data.documents?.bytes ?? 'Unavailable'],
      ['Document allowance bytes', data.documents?.limit_bytes ?? 'Unavailable'],
      ['API requests', data.metrics.requests],
      ['Server errors', data.metrics.errors],
      ['Average response ms', data.metrics.average_ms],
      ['Maximum response ms', data.metrics.max_ms],
      ['Failed sign-in requests', data.metrics.failures],
    ];
    const csv = rows
      .map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nyumba-system-summary.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="admin-dashboard">
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {!data ? (
        <section className="panel admin-access">
          <ShieldCheck size={28} />
          <h2>Administrator verification</h2>
          <p className="muted">
            This account is for system administration. Verify the code sent to your account email to
            open this dashboard for 30 minutes.
          </p>
          {status?.eligible === false ? (
            <p>Administrator access is required for this account.</p>
          ) : (
            <>
              {status && !status.email_available && (
                <p className="error">
                  Email verification is unavailable. Check the configured email service before
                  opening administrator controls.
                </p>
              )}
              <button
                className="primary"
                disabled={busy || !status?.email_available}
                onClick={() =>
                  void run(async () => {
                    await request('admin/challenge', {});
                    setNotice('An 8-digit code has been sent to your account email.');
                  })
                }
              >
                Send verification code
              </button>
              <AdminOfflineRecovery onVerified={refresh} />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await request('admin/verify', { code });
                    setCode('');
                    setNotice('Administrator access verified.');
                    await refresh();
                  });
                }}
              >
                <label htmlFor="admin-code">Verification code</label>
                <input
                  id="admin-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{8}"
                  maxLength={8}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
                <button className="primary" disabled={busy || code.length !== 8}>
                  Open administrator dashboard
                </button>
              </form>
            </>
          )}
        </section>
      ) : (
        <>
          <div className="admin-toolbar">
            <span className="muted">
              Updated{' '}
              {new Date(data.generated_at).toLocaleString('en-UG', { timeZone: 'Africa/Kampala' })}{' '}
              · Uganda time
            </span>
            <div className="admin-row-actions">
              <button className="secondary" onClick={downloadSummary}>
                <Download size={16} /> Export summary
              </button>
              <button className="secondary" disabled={busy} onClick={() => void run(refresh)}>
                <RefreshCw size={16} /> Refresh
              </button>
            </div>
          </div>
          {alerts.length > 0 && (
            <div className="admin-alerts" role="status">
              <AlertTriangle size={20} />
              <div>
                <strong>Needs your attention</strong>
                <ul>
                  {alerts.map((alert) => (
                    <li key={alert}>{alert}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <nav className="admin-jump-nav" aria-label="Administration sections">
            <a href="#admin-health">Health & backups</a>
            <a href="#admin-accounts">Landlord accounts</a>
            <a href="#admin-subscriptions">Subscriptions</a>
            <a href="#admin-sms">SMS demand</a>
            <a href="#admin-storage">Storage</a>
            <a href="#admin-recovery">Account recovery</a>
            <a href="#admin-activity">Activity</a>
          </nav>
          <div className="admin-stats">
            {[
              ['Landlord accounts', n(data.landlords), Users, 'Registered landlords'],
              [
                'Active landlords',
                n(data.active_landlords),
                Activity,
                'With an unexpired sign-in session',
              ],
              [
                'Properties',
                n(data.properties),
                Building2,
                `Tenant records: ${n(data.tenant_records)} · Receipts: ${n(data.receipts)}`,
              ],
              [
                'Private document storage',
                data.documents ? size(data.documents.bytes) : 'Unavailable',
                HardDrive,
                data.documents
                  ? `${n(data.documents.files)} files · ${size(data.documents.limit_bytes)} shared allowance`
                  : 'Storage statistics unavailable',
              ],
            ].map(([label, value, Icon, detail]: any) => (
              <section className="panel admin-stat" key={label}>
                <Icon size={20} />
                <span className="muted">{label}</span>
                <strong>{value}</strong>
                <small className="muted">{detail}</small>
              </section>
            ))}
          </div>
          <div className="admin-columns" id="admin-health">
            <section className="panel admin-section">
              <div className="panel-heading">
                <h2>System health</h2>
                <span className="status">{health}</span>
              </div>
              <p className="muted">
                Live readiness checks the database and deployed website files.
              </p>
              <dl className="admin-measures">
                <div>
                  <dt>API requests</dt>
                  <dd>{n(data.metrics.requests)}</dd>
                </div>
                <div>
                  <dt>Server errors</dt>
                  <dd>{n(data.metrics.errors)}</dd>
                </div>
                <div>
                  <dt>Average API response</dt>
                  <dd>{n(data.metrics.average_ms)} ms</dd>
                </div>
                <div>
                  <dt>Slowest API response</dt>
                  <dd>{n(data.metrics.max_ms)} ms</dd>
                </div>
                <div>
                  <dt>Failed sign-in requests</dt>
                  <dd>{n(data.metrics.failures)}</dd>
                </div>
              </dl>
              <p className="muted">
                Last 24 hours, grouped by UTC hour. Measures Nyumba API handling only; excludes
                network time and failures before the application.
              </p>
              <details className="admin-hourly">
                <summary>View hourly performance</summary>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Hour · UTC</th>
                        <th>Requests</th>
                        <th>Errors</th>
                        <th>Average</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.hours.map((hour: Row) => (
                        <tr key={hour.hour}>
                          <td>{hour.hour.replace('T', ' ')}:00</td>
                          <td>{n(hour.requests)}</td>
                          <td>{n(hour.errors)}</td>
                          <td>
                            {hour.requests ? Math.round(hour.total_ms / hour.requests) : 0} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
            <section className="panel admin-section">
              <div className="panel-heading">
                <h2>Backup protection</h2>
                <ShieldCheck size={20} />
              </div>
              <span
                className={`admin-badge ${['failed', 'error', 'stale'].includes(backup.status) ? 'warning' : ''}`}
              >
                {backupLabel}
              </span>
              <p>{backup.message}</p>
              <dl className="admin-measures">
                <div>
                  <dt>Last successful backup</dt>
                  <dd>{date(backup.last_success)}</dd>
                </div>
                <div>
                  <dt>Last recovery verification</dt>
                  <dd>{date(backup.last_verified)}</dd>
                </div>
                <div>
                  <dt>Automatic schedule</dt>
                  <dd>{backup.scheduled ? 'Enabled' : 'Not enabled'}</dd>
                </div>
              </dl>
              {backup.last_error && (
                <p className="error" role="alert">
                  {typeof backup.last_error === 'string'
                    ? backup.last_error
                    : 'The latest backup did not complete. Retry and check the service.'}
                </p>
              )}
              {backup.can_run !== false &&
                !['unconfigured', 'not_configured', 'not_active'].includes(backup.status) && (
                  <button
                    className="secondary"
                    disabled={busy || backup.status === 'running'}
                    onClick={() => {
                      setBackupConfirm(true);
                      setBackupPassword('');
                    }}
                  >
                    Run backup now
                  </button>
                )}
              {backupConfirm && (
                <form
                  className="admin-backup-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      try {
                        const result = await request('admin/backups/run', {
                          password: backupPassword,
                        });
                        setNotice(
                          result.started
                            ? 'Backup started. Refresh to check its result.'
                            : 'Backup request accepted. Refresh to check its result.',
                        );
                        setBackupConfirm(false);
                        await refresh();
                      } finally {
                        setBackupPassword('');
                      }
                    });
                  }}
                >
                  <label>
                    Your administrator password
                    <PasswordInput
                      type="password"
                      autoComplete="current-password"
                      maxLength={128}
                      value={backupPassword}
                      onChange={(e) => setBackupPassword(e.target.value)}
                      required
                    />
                  </label>
                  <div className="admin-row-actions">
                    <button className="primary" disabled={busy || !backupPassword}>
                      Start backup
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        setBackupConfirm(false);
                        setBackupPassword('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              <h3>Privacy by design</h3>
              <p className="muted">
                Account management shows landlord identity and usage counts. Tenant ID photos,
                individual rent records, passwords and reset codes remain private.
              </p>
            </section>
          </div>
          <div id="admin-subscriptions">
            <SubscriptionTracking />
          </div>
          <AdminSms key={data.generated_at} />
          <StorageUsage admin key={'storage-' + data.generated_at} />
          <details id="admin-recovery" className="panel admin-section" style={{ marginBottom: 24 }}>
            <summary>Administrator account recovery and email settings</summary>
            <AdminRecoverySettings />
          </details>
          <div id="admin-accounts">
            <LandlordDirectory
              onExpired={() => {
                setData(null);
                setError('Administrator verification expired. Request a new code to continue.');
              }}
              onChanged={refresh}
            />
          </div>
          <section className="panel admin-section" id="admin-activity">
            <div className="panel-heading">
              <h2>Administrator activity</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.audit.map((r: Row, i: number) => (
                    <tr key={i}>
                      <td>{r.action.replace('admin.', '').replaceAll('_', ' ')}</td>
                      <td>
                        {new Date(r.created_at).toLocaleString('en-UG', {
                          timeZone: 'Africa/Kampala',
                        })}
                      </td>
                    </tr>
                  ))}
                  {!data.audit.length && (
                    <tr>
                      <td colSpan={2} className="muted">
                        No administrator activity to show.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="muted">
              Latest 20 administrator events. Verification codes and private record contents are
              excluded.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
