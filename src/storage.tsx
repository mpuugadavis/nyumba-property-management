import React, { useEffect, useState } from 'react';
type Row = Record<string, any>;
const size = (n: number) =>
  n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(2) + ' GB' : (n / 1024 ** 2).toFixed(1) + ' MB';
export function StorageUsage({ admin = false }: { admin?: boolean }) {
  const [data, setData] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    try {
      const r = await fetch(admin ? '/api/admin/storage' : '/api/storage', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Storage usage unavailable');
      setData(d);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [admin]);
  return (
    <section
      className="panel billing-section"
      id={admin ? 'admin-storage' : undefined}
      aria-label="Document storage usage"
    >
      <div className="panel-heading">
        <h2>{admin ? 'Storage monitoring' : 'Document storage'}</h2>
        <button className="secondary" disabled={busy} onClick={() => void load()}>
          {busy ? 'Refreshing…' : 'Refresh usage'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && busy && (
        <p className="muted" role="status">
          Loading document storage…
        </p>
      )}
      {data &&
        (admin ? (
          <>
            <div className="billing-facts">
              <div>
                <span>Tracked R2 storage</span>
                <strong>{size(data.actual_r2_bytes)}</strong>
              </div>
              <div>
                <span>Retained private SQLite files</span>
                <strong>{size(data.legacy_bytes)}</strong>
              </div>
              <div>
                <span>Allocated across accounts</span>
                <strong>{size(data.allocated)}</strong>
              </div>
              <div>
                <span>Shared R2 free tier</span>
                <strong>10 GB-month</strong>
              </div>
              <div>
                <span>Remaining free capacity estimate</span>
                <strong>{size(data.remaining_free_estimate)}</strong>
              </div>
              <div>
                <span>Estimated storage at this level</span>
                <strong>USD {data.estimated_storage_usd_month.toFixed(2)}/month</strong>
              </div>
            </div>
            <p className="muted">
              Allocations are limits, not stored bytes. The free allowance is shared across the
              Cloudflare account, including other buckets. These figures cover Nyumba metadata.
              Daily usage peaks and provider GB-month billing differ; operations and other account
              usage are excluded from the cost estimate.
            </p>
            {data.actual_r2_bytes >= data.free_shared_bytes * 0.8 && (
              <p className="error">
                Shared free capacity needs attention. Additional uploads may be blocked.
              </p>
            )}
            <h3>Storage by plan</h3>
            {data.by_plan.map((p: Row) => (
              <p key={p.name}>
                {p.name}: {size(p.used)} used · {size(p.allocated)} allocated
              </p>
            ))}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Landlord</th>
                    <th>Used</th>
                    <th>Allocated</th>
                    <th>Usage</th>
                  </tr>
                </thead>
                <tbody>
                  {data.owners.map((o: Row) => (
                    <tr key={o.id}>
                      <td>{o.name}</td>
                      <td>{size(o.used)}</td>
                      <td>{size(o.allocated)}</td>
                      <td>
                        {o.percent}% {o.warning ? '· ' + o.warning : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details>
              <summary>Recorded daily usage peaks</summary>
              {data.daily_peaks.map((s: Row) => (
                <p key={s.day}>
                  {s.day}: {size(s.bytes)}
                </p>
              ))}
            </details>
          </>
        ) : (
          <>
            <div className="billing-facts">
              <div>
                <span>Allocated</span>
                <strong>{size(data.allocated)}</strong>
              </div>
              <div>
                <span>Used</span>
                <strong>{size(data.used)}</strong>
              </div>
              <div>
                <span>Remaining</span>
                <strong>{size(data.remaining)}</strong>
              </div>
              <div>
                <span>Usage</span>
                <strong>{data.percent}%</strong>
              </div>
            </div>
            <progress
              aria-label="Document storage used"
              value={Math.min(100, data.percent)}
              max={100}
              style={{ width: '100%', accentColor: 'var(--teal, #0c7874)' }}
            />
            {data.warning && (
              <p className={data.percent >= 95 ? 'error' : 'notice'}>
                {data.percent >= 100
                  ? 'Storage allowance reached. Uploads are blocked.'
                  : data.percent >= 95
                    ? 'Storage is at least 95% full.'
                    : 'Storage is at least 80% full.'}{' '}
                Delete unneeded documents to free space.
              </p>
            )}
            <p className="muted">
              Documents remain private. Individual uploads are limited to 5 MB. Shared provider and
              independent backup capacity also apply. Storage purchases are not available.
            </p>
          </>
        ))}
    </section>
  );
}
