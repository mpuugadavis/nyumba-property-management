import React, { useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw, Users, Building2, Activity, HardDrive } from 'lucide-react';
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
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Unable to load system monitoring');
  return data;
}
export function AdminDashboard() {
  const [status, setStatus] = useState<Row | null>(null),
    [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [code, setCode] = useState(''),
    [busy, setBusy] = useState(false);
  const [health, setHealth] = useState('Checking');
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
            Your landlord sign-in stays separate from system monitoring. Verify the code sent to
            your account email to open this dashboard for 30 minutes.
          </p>
          {status?.eligible === false ? (
            <p>Administrator access is required for this account.</p>
          ) : (
            <>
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
            <button className="secondary" disabled={busy} onClick={() => void run(refresh)}>
              <RefreshCw size={16} /> Refresh
            </button>
          </div>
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
                `${n(data.tenant_records)} tenant records · ${n(data.receipts)} receipts`,
              ],
              [
                'Private document storage',
                data.documents
                  ? `${(data.documents.bytes / 1048576).toFixed(1)} MB`
                  : 'Unavailable',
                HardDrive,
                data.documents
                  ? `${n(data.documents.files)} files · 50 MB shared allowance`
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
          <div className="admin-columns">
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
                network time and failures before the application. Monitoring starts with this
                release.
              </p>
            </section>
            <section className="panel admin-section">
              <div className="panel-heading">
                <h2>Backup protection</h2>
                <ShieldCheck size={20} />
              </div>
              <span className="status">Setup pending</span>
              <p>{data.backups.message}</p>
              <p className="muted">
                No successful automated backup or recovery test is claimed. Credentials alone do not
                protect records.
              </p>
              <h3>Privacy by design</h3>
              <p className="muted">
                This dashboard shows aggregate usage. Tenant ID photos, rent details, passwords and
                reset codes are never shown here.
              </p>
            </section>
          </div>
          <section className="panel admin-section">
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
