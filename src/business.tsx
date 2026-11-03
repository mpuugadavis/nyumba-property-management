import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Download, FileSpreadsheet, ShieldCheck, UploadCloud, X } from 'lucide-react';
type Row = Record<string, any>;
type Props = { request: (path: string, body?: Row) => Promise<any>; refresh: () => Promise<void> };
const ugx = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n || 0);
const localToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
function RemovalConfirmation({
  title,
  description,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  onConfirm: (reason: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const heading = React.useId();
  return (
    <section className="panel admin-section" aria-labelledby={heading}>
      <h3 id={heading}>{title}</h3>
      <p>{description}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form
        className="business-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const reason = String(new FormData(e.currentTarget).get('reason') || '');
          setBusy(true);
          setError('');
          try {
            await onConfirm(reason);
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Reason for deletion
          <textarea name="reason" maxLength={1000} required autoFocus />
        </label>
        <label className="check-field">
          <input type="checkbox" required />I have checked this entry and confirm deletion.
        </label>
        <div className="actions">
          <button className="primary" disabled={busy}>
            {busy ? 'Deleting…' : 'Confirm deletion'}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
export function Deposits({ request }: Props) {
  const [deleting, setDeleting] = useState<Row | null>(null);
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
      {deleting && (
        <RemovalConfirmation
          title="Delete deposit entry"
          description={`${deleting.tenant_name} · ${deleting.unit} · ${ugx(deleting.amount)} · ${deleting.kind} · ${deleting.event_date}. This entry will stop counting towards the deposit held. Its original details and your deletion reason remain in the history.`}
          onCancel={() => setDeleting(null)}
          onConfirm={async (reason) => {
            await request(`deposits/${deleting.id}/delete`, { reason, confirm: true });
            setDeleting(null);
            setNotice('Deposit entry deleted. Held balances have been recalculated.');
            await load().catch(() =>
              setNotice('Deposit entry deleted. Refresh to see updated balances.'),
            );
          }}
        />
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
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {r.events.map((e: Row) => (
                    <tr key={e.id}>
                      <td>{e.event_date}</td>
                      <td>{e.kind === 'opening' ? 'Opening deposit held' : e.kind}</td>
                      <td>{ugx(e.amount)}</td>
                      <td>
                        {e.notes}
                        {e.deleted_at && <p className="muted">Deleted: {e.deletion_reason}</p>}
                      </td>
                      <td>
                        {e.deleted_at ? (
                          <span className="muted">Deleted</span>
                        ) : (
                          <button
                            className="link"
                            onClick={() =>
                              setDeleting({ ...e, tenant_name: r.tenant_name, unit: r.unit })
                            }
                          >
                            Delete entry
                          </button>
                        )}
                      </td>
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
  const [batches, setBatches] = useState<Row[]>([]),
    [deletingBatch, setDeletingBatch] = useState<Row | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState(template),
    [fileName, setFileName] = useState(''),
    [readingFile, setReadingFile] = useState(false),
    [preview, setPreview] = useState<Row | null>(null),
    [openings, setOpenings] = useState<Row[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [settlement, setSettlement] = useState<Row | null>(null),
    [key, setKey] = useState(crypto.randomUUID());
  const hasImportData = Boolean(csv.trim()) && csv.trim() !== template.trim();
  function resetSource() {
    setCsv(template);
    setFileName('');
    setPreview(null);
    setConfirmed(false);
    setError('');
    setNotice('');
    if (fileInput.current) fileInput.current.value = '';
  }
  async function readFile(file: File) {
    resetSource();
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a CSV file. In Excel, save your completed template as CSV.');
      return;
    }
    if (file.size > 500000) {
      setError('Choose a CSV file smaller than 500 KB.');
      return;
    }
    setReadingFile(true);
    try {
      const content = await file.text();
      if (!content.trim() || content.trim() === template.trim()) {
        setError('This file has no tenant rows. Fill in the template, then upload it again.');
        return;
      }
      setCsv(content);
      setFileName(file.name);
    } catch {
      setError('This file could not be read. Choose it again or paste the CSV below.');
    } finally {
      setReadingFile(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }
  async function load() {
    const [balances, imports] = await Promise.all([
      request('opening-balances'),
      request('imports/tenants'),
    ]);
    setOpenings(balances);
    setBatches(imports);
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
      <section
        className="panel admin-section tenant-import-panel"
        aria-labelledby="tenant-import-title"
      >
        <div className="import-intro">
          <span className="import-heading-icon">
            <FileSpreadsheet size={23} />
          </span>
          <div>
            <h2 id="tenant-import-title">Bring existing tenants into Nyumba</h2>
            <p className="muted">
              Add your tenants, opening rent balances and deposits from one spreadsheet. Create the
              properties and units first.
            </p>
          </div>
        </div>
        <div className="import-steps">
          <section className="import-step">
            <div className="import-step-title">
              <span className="import-step-number">1</span>
              <h3>Prepare your spreadsheet</h3>
            </div>
            <p className="muted">
              Download the template, fill in one tenant per row in Excel, then save it as a CSV
              file.
            </p>
            <button className="secondary" onClick={download}>
              <Download size={17} />
              Download CSV template
            </button>
            <span className="import-file-hint">Up to 500 tenants · Monthly rent</span>
          </section>
          <section className="import-step">
            <div className="import-step-title">
              <span className="import-step-number">2</span>
              <h3>Upload your completed file</h3>
            </div>
            <div
              className={`import-upload-area ${hasImportData ? 'has-file' : ''}`}
              aria-busy={readingFile}
            >
              {hasImportData ? (
                <>
                  <FileSpreadsheet size={25} aria-hidden="true" />
                  <div className="import-file-info" role="status">
                    <strong>{fileName || 'Pasted CSV data'}</strong>
                    <span>Ready to review</span>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Remove import data"
                    onClick={resetSource}
                    disabled={busy || readingFile}
                  >
                    <X size={18} />
                  </button>
                </>
              ) : (
                <>
                  <UploadCloud size={27} aria-hidden="true" />
                  <div className="import-file-info">
                    <strong>{readingFile ? 'Reading your file…' : 'Choose a CSV file'}</strong>
                    <span>CSV format · Up to 500 KB</span>
                  </div>
                </>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              hidden
              aria-label="Choose tenant import CSV"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
              }}
            />
            <button
              type="button"
              className="secondary"
              disabled={busy || readingFile}
              onClick={() => fileInput.current?.click()}
            >
              <UploadCloud size={17} />
              {hasImportData ? 'Choose another file' : 'Choose CSV file'}
            </button>
          </section>
        </div>
        <details className="import-help">
          <summary>How opening balances work</summary>
          <dl className="import-field-guide">
            <div>
              <dt>
                Move-in date <code>move_in</code>
              </dt>
              <dd>The date the tenant moved in.</dd>
            </div>
            <div>
              <dt>
                Start tracking rent <code>track_from</code>
              </dt>
              <dd>
                When Nyumba should start charging rent. For rent already paid ahead, use the
                existing coverage end date.
              </dd>
            </div>
            <div>
              <dt>
                Earlier unpaid rent <code>opening_arrears</code>
              </dt>
              <dd>
                Rent owed before the tracking start. New rent from that date is calculated
                separately.
              </dd>
            </div>
            <div>
              <dt>
                Deposit already held <code>deposit_held</code>
              </dt>
              <dd>The tenant’s deposit you already hold, kept separate from rent.</dd>
            </div>
          </dl>
          <p className="small muted">
            Use YYYY-MM-DD dates and whole UGX amounts without commas. Each row needs a distinct
            available unit. Keep phone numbers as text in Excel.
          </p>
        </details>
        <details className="import-editor">
          <summary>Paste or edit CSV instead</summary>
          <p className="small muted">Paste your completed CSV, including the column headings.</p>
          <textarea
            aria-label="Tenant import CSV"
            className="business-csv"
            value={csv}
            spellCheck={false}
            disabled={busy || readingFile}
            onChange={(e) => {
              setCsv(e.target.value);
              setFileName('');
              setPreview(null);
              setConfirmed(false);
              setError('');
              setNotice('');
            }}
          />
        </details>
        <div className="import-actions">
          <p className="small muted">
            <ShieldCheck size={17} />
            You’ll review every row before anything is imported.
          </p>
          <button
            className="primary"
            disabled={busy || readingFile || !hasImportData}
            onClick={() =>
              void run(async () => {
                setPreview(await request('imports/tenants/preview', { csv }));
                setConfirmed(false);
                setNotice('Review every row and amount before importing.');
              })
            }
          >
            {busy ? 'Preparing preview…' : 'Preview import'}
            <ArrowRight size={17} />
          </button>
        </div>
      </section>
      {preview && (
        <section className="panel admin-section">
          <h2>
            Import preview · {preview.totals.tenants}{' '}
            {preview.totals.tenants === 1 ? 'tenant' : 'tenants'}
          </h2>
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
                setFileName('');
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
      {deletingBatch && (
        <RemovalConfirmation
          title="Delete imported batch"
          description={`Remove all ${deletingBatch.count} tenants in batch ${deletingBatch.id.slice(0, 8)} from the active list and end their room assignments now. Financial records, receipts, deposits and earlier unpaid balances remain. Each newly deleted tenant keeps portal access for three months. This does not delete other batches.`}
          onCancel={() => setDeletingBatch(null)}
          onConfirm={async (reason) => {
            await request(`imports/tenants/${deletingBatch.id}/delete`, { reason, confirm: true });
            setDeletingBatch(null);
            setNotice('Batch deleted from the active list. Records have been retained.');
            await Promise.all([load(), refresh()]).catch(() =>
              setNotice('Batch deleted. Refresh to see the updated tenant list.'),
            );
          }}
        />
      )}
      <section className="panel admin-section">
        <h2>Imported batches</h2>
        <p className="muted">
          Your 50 most recent imports. Delete a batch to remove its tenants from the active list
          together; their saved records remain.
        </p>
        {!batches.length && <p>No completed imports yet.</p>}
        {batches.map((batch) => (
          <div key={batch.id} className="info" style={{ display: 'block' }}>
            <strong>
              {batch.count} tenants · Batch {batch.id.slice(0, 8)}
            </strong>
            {batch.created_at && (
              <p className="muted">
                Imported{' '}
                {new Date(batch.created_at).toLocaleString('en-UG', { timeZone: 'Africa/Kampala' })}
              </p>
            )}
            <details>
              <summary>View tenants in this batch</summary>
              <ul>
                {batch.tenants.map((name: string, index: number) => (
                  <li key={index}>{name}</li>
                ))}
              </ul>
            </details>
            {batch.deleted_at ? (
              <p>Deleted · {batch.reason}</p>
            ) : (
              <button className="link" onClick={() => setDeletingBatch(batch)}>
                Delete batch
              </button>
            )}
          </div>
        ))}
      </section>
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
