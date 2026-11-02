import React, { useEffect, useState } from 'react';
type Row = Record<string, any>;
type Props = { request: (path: string, body?: Row) => Promise<any>; refresh: () => Promise<void> };
const ugx = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n || 0);
const localToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
export function Deposits({ request }: Props) {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [key, setKey] = useState(crypto.randomUUID());
  async function load() {
    setRows(await request('deposits'));
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  return (
    <div className="business-page">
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
      <div className="admin-columns">
        <section className="panel admin-section">
          <h2>Record a deposit entry</h2>
          <p className="muted">
            Record deposits received, refunds already made or agreed deductions. These are separate
            from rent and do not extend rent coverage.
          </p>
          <form
            className="business-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                body = Object.fromEntries(new FormData(form));
              setBusy(true);
              setError('');
              try {
                await request('deposits', {
                  ...body,
                  amount: Number(body.amount),
                  request_key: key,
                });
                setKey(crypto.randomUUID());
                form.reset();
                setNotice('Deposit entry saved. No money was transferred.');
                await load().catch(() =>
                  setNotice(
                    'Deposit entry saved. Balances could not refresh; refresh this page before recording another entry.',
                  ),
                );
              } catch (e: any) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Tenant / room
              <select name="tenancy_id" required defaultValue="">
                <option value="" disabled>
                  Choose an assignment
                </option>
                {rows.map((r) => (
                  <option key={r.tenancy_id} value={r.tenancy_id}>
                    {r.tenant_name} · {r.property} · {r.unit}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Entry type
              <select name="kind">
                <option value="received">Deposit received</option>
                <option value="deduction">Agreed deduction</option>
                <option value="refund">Refund already made</option>
              </select>
            </label>
            <label>
              Amount (UGX)
              <input name="amount" type="number" min="1" step="1" max="1000000000000" required />
            </label>
            <label>
              Date
              <input
                name="event_date"
                type="date"
                max={localToday()}
                defaultValue={localToday()}
                required
              />
            </label>
            <label>
              Reason / reference
              <textarea name="notes" maxLength={1000} required />
            </label>
            <button className="primary" disabled={busy || !rows.length}>
              Save deposit entry
            </button>
          </form>
        </section>
        <section className="panel admin-section">
          <span className="eyebrow">DEPOSITS CURRENTLY HELD</span>
          <h2>{ugx(rows.reduce((sum, r) => sum + r.held, 0))}</h2>
          <p className="muted">
            Opening deposits and deposits received, less refunds and deductions. Deposit money is
            not rent income.
          </p>
        </section>
      </div>
      {rows
        .filter((r) => r.events.length)
        .map((r) => (
          <section className="panel admin-section" key={r.tenancy_id}>
            <div className="panel-heading">
              <h2>
                {r.tenant_name} · {r.property} · {r.unit}
              </h2>
              <strong>{ugx(r.held)} held</strong>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Entry</th>
                    <th>Amount</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {r.events.map((e: Row) => (
                    <tr key={e.id}>
                      <td>{e.event_date}</td>
                      <td>{e.kind === 'opening' ? 'Opening deposit held' : e.kind}</td>
                      <td>{ugx(e.amount)}</td>
                      <td>{e.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </div>
  );
}
const template =
  'property,unit,tenant_name,phone,move_in,track_from,opening_arrears,deposit_held\n';
export function OpeningImport({ request, refresh }: Props) {
  const [csv, setCsv] = useState(template),
    [preview, setPreview] = useState<Row | null>(null),
    [openings, setOpenings] = useState<Row[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [settlement, setSettlement] = useState<Row | null>(null),
    [key, setKey] = useState(crypto.randomUUID());
  async function load() {
    setOpenings(await request('opening-balances'));
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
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
  function download() {
    const url = URL.createObjectURL(new Blob([template], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nyumba-tenant-import-template.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="business-page">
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
      <section className="panel admin-section">
        <h2>Bring existing tenants into Nyumba</h2>
        <p className="muted">
          Import up to 500 tenants with monthly rent from a CSV exported by Excel. Create the
          properties and units first. The import creates tenants and room assignments; it does not
          create old cash receipts.
        </p>
        <details>
          <summary>How opening balances work</summary>
          <p>
            <strong>move_in</strong> is the actual move-in date. <strong>track_from</strong> is the
            first date Nyumba should charge new rent from, or the existing paid-through end date.
            Earlier unpaid rent goes in <strong>opening_arrears</strong>; the old deposit currently
            held goes in <strong>deposit_held</strong>. Use YYYY-MM-DD dates and whole UGX amounts
            without commas. Each row must use a distinct available unit. Any regular rent from
            track_from through today is billed in addition to the opening arrears.
          </p>
          <p>
            Example: a tenant who moved in on 2026-01-01 is covered through 2026-12-01, owes UGX
            30,000 from an earlier period and has a UGX 100,000 deposit. Set move_in to 2026-01-01,
            track_from to 2026-12-01, opening_arrears to 30000 and deposit_held to 100000.
          </p>
          <p>
            Quote CSV fields containing commas, including property names. Format phone numbers as
            text in Excel.
          </p>
        </details>
        <button className="secondary" onClick={download}>
          Download CSV template
        </button>
        <label className="business-upload">
          Choose a CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                if (file.size > 500000) {
                  setError('Choose a CSV smaller than 500 KB');
                  return;
                }
                void file.text().then((t) => {
                  setCsv(t);
                  setPreview(null);
                  setConfirmed(false);
                });
              }
            }}
          />
        </label>
        <textarea
          aria-label="Tenant import CSV"
          className="business-csv"
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setPreview(null);
            setConfirmed(false);
          }}
        />
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setPreview(await request('imports/tenants/preview', { csv }));
              setConfirmed(false);
              setNotice('Review every row and amount before importing.');
            })
          }
        >
          Preview import
        </button>
      </section>
      {preview && (
        <section className="panel admin-section">
          <h2>Import preview · {preview.totals.tenants} tenants</h2>
          <p>
            Opening arrears: {ugx(preview.totals.opening_arrears)} · Deposit already held:{' '}
            {ugx(preview.totals.deposit_held)}
          </p>
          <p className="muted">
            Regular rent from the tracking start through today:{' '}
            {ugx(preview.totals.rent_since_tracking_start)}. This is added to opening arrears; no
            cash is recorded by importing.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Tenant</th>
                  <th>Property / unit</th>
                  <th>Move-in</th>
                  <th>Tracking starts</th>
                  <th>Opening arrears</th>
                  <th>Deposit held</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r: Row) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>
                      {r.tenant_name}
                      <br />
                      {r.phone}
                    </td>
                    <td>
                      {r.property} · {r.unit}
                    </td>
                    <td>{r.move_in}</td>
                    <td>{r.track_from}</td>
                    <td>{ugx(r.opening_arrears)}</td>
                    <td>{ugx(r.deposit_held)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I have checked all tenants, dates and opening amounts.
          </label>
          <button
            className="primary"
            disabled={busy || !confirmed}
            onClick={() =>
              void run(async () => {
                const result = await request('imports/tenants/commit', {
                  id: preview.id,
                  confirm: true,
                });
                setNotice(
                  `${result.imported} tenants imported. No historical cash receipts were generated.`,
                );
                setPreview(null);
                setCsv(template);
                await Promise.all([load(), refresh()]).catch(() =>
                  setNotice(
                    `${result.imported} tenants imported. Refresh this page to see the updated records.`,
                  ),
                );
              })
            }
          >
            Confirm and import
          </button>
        </section>
      )}
      <section className="panel admin-section">
        <h2>Opening rent balances</h2>
        <p className="muted">
          These are earlier arrears brought into Nyumba. Record actual cash received against them
          separately from paying for a new rental period.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tenant / unit</th>
                <th>Tracking starts</th>
                <th>Original arrears</th>
                <th>Still owed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {openings.map((r) => (
                <tr key={r.tenancy_id}>
                  <td>
                    {r.tenant_name} · {r.unit}
                  </td>
                  <td>{r.track_from}</td>
                  <td>{ugx(r.arrears)}</td>
                  <td>{ugx(r.balance)}</td>
                  <td>
                    {r.balance > 0 && (
                      <button
                        className="link"
                        onClick={() => {
                          setSettlement(r);
                          setKey(crypto.randomUUID());
                        }}
                      >
                        Record arrears cash received
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {settlement && (
          <form
            className="business-form"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                const receipt = await request('opening-balances/settle', {
                  ...fields,
                  tenancy_id: settlement.tenancy_id,
                  request_key: key,
                });
                setSettlement(null);
                setNotice(
                  `Opening arrears cash recorded. Receipt ${receipt.number} is available in Receipts.`,
                );
                await Promise.all([load(), refresh()]).catch(() =>
                  setNotice(
                    `Opening arrears cash saved. Receipt ${receipt.number} is available in Receipts. Refresh this page to see the updated balance.`,
                  ),
                );
              });
            }}
          >
            <h3>
              {settlement.tenant_name} · {ugx(settlement.balance)} opening arrears
            </h3>
            <label>
              Cash received (UGX)
              <input
                name="amount"
                type="number"
                min={1}
                max={settlement.balance}
                step={1}
                required
              />
            </label>
            <label>
              Date received
              <input
                name="payment_date"
                type="date"
                max={localToday()}
                defaultValue={localToday()}
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              Save and issue receipt
            </button>
            <button type="button" className="secondary" onClick={() => setSettlement(null)}>
              Cancel
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
