import { PasswordInput } from './password-input';
import { displayDate } from '../shared/display.mjs';
import { moveOutDates } from './move-out-dates';
import { t as tr } from './i18n';
import React, { useEffect, useState } from 'react';
import { Download, FileText, Save, ShieldCheck } from 'lucide-react';

type Row = Record<string, any>;
type Request = (path: string, body?: Row, method?: string) => Promise<any>;
const cash = (value: number) =>
  `UGX ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(value || 0)}`;
function nextBillingStart(item: Row, today: string) {
  const anchor = String(item.billing_start || item.start_date);
  const [year, month, day] = anchor.split('-').map(Number);
  for (let count = 0; count < 1300; count++) {
    const date = new Date(Date.UTC(year, month - 1 + count * Number(item.frequency || 1), 1));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, last));
    const candidate = date.toISOString().slice(0, 10);
    if (candidate > today) return candidate;
  }
  return today;
}

export function EntityEditor({
  kind,
  item,
  properties = [],
  request,
  onSaved,
  busy,
  setBusy,
  onError,
}: any) {
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        onError('');
        const body: Row = Object.fromEntries(new FormData(e.currentTarget));
        if (kind === 'units') {
          body.rent = Number(body.rent);
          body.unavailable = body.unavailable === 'on';
          body.archived = body.archived === 'on';
        }
        if (kind === 'properties') body.archived = body.archived === 'on';
        try {
          await request(`${kind}/${item.id}`, body, 'PUT');
          await onSaved();
        } catch (error: any) {
          onError(error.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {kind === 'properties' && (
        <>
          <Input label="Property name" name="name" value={item.name} />
          <Input label="District" name="district" value={item.district} />
          <Input
            label="Commercial house monthly rent (UGX)"
            name="commercial_rent"
            value={item.commercial_rent || ''}
            required={false}
            type="number"
            min="1"
          />
          <Input
            label="Single room monthly rent (UGX)"
            name="single_rent"
            value={item.single_rent || ''}
            required={false}
            type="number"
            min="1"
          />
          <Input
            label="Full family house monthly rent (UGX)"
            name="house_rent"
            value={item.house_rent || ''}
            type="number"
            min="1"
            required={false}
          />
          <Input
            label="Double room monthly rent (UGX)"
            name="double_rent"
            value={item.double_rent || ''}
            type="number"
            min="1"
            required={false}
          />
          <Input label="Physical address / area" name="address" value={item.address} />
          <label className="field">
            {tr('Property type')}
            <select name="type" defaultValue={item.type}>
              <option value="Residential">{tr('Residential')}</option>
              <option value="Family house">Full family house</option>
              <option value="Commercial">{tr('Commercial')}</option>
              <option value="Mixed use">{tr('Mixed use')}</option>
            </select>
          </label>
          <label className="check-field">
            <input type="checkbox" name="archived" defaultChecked={Boolean(item.archived)} />
            Archive property
          </label>
          <p className="small muted">
            Archiving preserves history. End active rental arrangements before archiving.
          </p>
        </>
      )}
      {kind === 'units' && (
        <>
          <Input label="Unit / room number" name="number" value={item.number} />
          <label className="field">
            {tr('Room type')}
            <select
              name="unit_type"
              defaultValue={item.unit_type || 'single'}
              onChange={(e) => {
                const property = properties.find((p: Row) => p.id === item.property_id);
                const rate =
                  property?.[
                    e.target.value === 'commercial'
                      ? 'commercial_rent'
                      : e.target.value === 'house'
                        ? 'house_rent'
                        : e.target.value === 'double'
                          ? 'double_rent'
                          : 'single_rent'
                  ];
                const input = e.currentTarget.form?.elements.namedItem(
                  'rent',
                ) as HTMLInputElement | null;
                if (input) input.value = rate ? String(rate) : '';
              }}
            >
              <option value="single">{tr('Single room')}</option>
              <option value="double">{tr('Double room')}</option>
              <option value="house">Full family house</option>
              <option value="commercial">Commercial house</option>
            </select>
          </label>
          <Input
            label="Reference rental rate (UGX)"
            name="rent"
            value={item.current_rent ?? item.rent}
            type="number"
            min="1"
            step="1"
          />
          <label className="check-field">
            <input type="checkbox" name="unavailable" defaultChecked={Boolean(item.unavailable)} />
            Mark unit unavailable
          </label>
          <label className="check-field">
            <input type="checkbox" name="archived" defaultChecked={Boolean(item.archived)} />{' '}
            Archive unit (keeps its history and releases its plan allowance)
          </label>
          <p className="small muted">
            Changing the reference rate does not rewrite a tenant’s rent agreement. Use Change rent
            for an effective-dated rent change.
          </p>
        </>
      )}
      {kind === 'tenants' && (
        <>
          <Input label="Full legal name" name="name" value={item.name} />
          <Input label="Telephone" name="phone" value={item.phone} type="tel" />
          <Input
            label="Emergency contact name"
            name="emergency_name"
            value={item.emergency_name}
            required={false}
          />
          <Input
            label="Emergency telephone"
            name="emergency_phone"
            value={item.emergency_phone}
            required={false}
          />
          <Input label="Notes" name="notes" value={item.notes} required={false} />
        </>
      )}
      <button className="primary wide" disabled={busy}>
        <Save size={16} />
        {busy ? 'Saving…' : 'Save changes'}
      </button>
    </form>
  );
}

export function TenancyAction({
  mode,
  item,
  today,
  request,
  onSaved,
  busy,
  setBusy,
  onError,
}: any) {
  const moveOut = moveOutDates(item, today);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const body: Row = Object.fromEntries(new FormData(e.currentTarget));
        if (body.rent) body.rent = Number(body.rent);
        setBusy(true);
        onError('');
        try {
          await request(`tenancies/${item.id}/${mode === 'end' ? 'end' : 'rates'}`, body);
          await onSaved();
        } catch (error: any) {
          onError(error.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {mode === 'end' ? (
        <>
          <p>
            End this tenant’s rental arrangement. Their rent records and receipts will remain in the
            system. The room becomes vacant from the end date.
          </p>
          <Input
            label="Move-out / end date"
            name="end_date"
            type="date"
            value={moveOut.suggested}
            min={moveOut.min}
            max={moveOut.max}
          />
          {item.end_date && (
            <p className="small muted">
              Move-out is already set for {item.end_date}. To leave earlier, choose a date on or
              before that date. Ending the rental does not change the dates on saved receipts.
            </p>
          )}
          <button
            type="button"
            className="link"
            onClick={(e) => {
              const input = e.currentTarget.form?.elements.namedItem(
                'end_date',
              ) as HTMLInputElement;
              if (input) {
                input.value = moveOut.suggested;
                input.focus();
              }
            }}
          >
            Use suggested date: {moveOut.suggested}
          </button>
          <p className="small muted">
            The end date is the first day this tenant no longer occupies the room.
          </p>
        </>
      ) : (
        <>
          <Input
            label="New rent per billing period (UGX)"
            name="rent"
            type="number"
            min="1"
            step="1"
            value={item.current_rent ?? item.rent}
          />
          <Input
            label="Effective billing date"
            name="effective_date"
            type="date"
            value={nextBillingStart(item, today)}
          />
          <p className="small muted">
            Choose a future billing-period start. Already issued charges and receipts stay
            unchanged.
          </p>
        </>
      )}
      <button className="primary wide" disabled={busy}>
        {busy ? 'Saving…' : mode === 'end' ? 'Confirm move-out' : 'Save rent change'}
      </button>
    </form>
  );
}

function Input({ label, name, value, type = 'text', required = true, ...rest }: any) {
  return (
    <label className="field">
      {tr(label)}
      {type === 'password' ? (
        <PasswordInput name={name} defaultValue={value || ''} required={required} {...rest} />
      ) : (
        <input name={name} type={type} defaultValue={value || ''} required={required} {...rest} />
      )}
    </label>
  );
}

export function Reports({ portfolio, request, initialTenant = '', onTenantClear }: any) {
  const monthRange = (month: string) => {
    const [year, number] = month.split('-').map(Number);
    return {
      from: month + '-01',
      to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10),
    };
  };
  const [period, setPeriod] = useState('month');
  const [month, setMonth] = useState(portfolio.today.slice(0, 7));
  const [from, setFrom] = useState(portfolio.today.slice(0, 7) + '-01');
  const [to, setTo] = useState(monthRange(portfolio.today.slice(0, 7)).to);
  const [property, setProperty] = useState('');
  const [tenant, setTenant] = useState(initialTenant);
  const [report, setReport] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [grouping, setGrouping] = useState('month');
  useEffect(() => {
    setTenant(initialTenant);
  }, [initialTenant]);
  const query = new URLSearchParams({
    from,
    to,
    ...(property ? { property_id: property } : {}),
    ...(tenant ? { tenant_id: tenant } : {}),
  }).toString();
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setReport(null);
    request(`reports?${query}`)
      .then((result: Row) => {
        if (active) setReport(result);
      })
      .catch((err: Error) => {
        if (active) {
          setReport(null);
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);
  const shortcut = (value: string) => {
    setPeriod(value);
    if (value === 'day') {
      setFrom(portfolio.today);
      setTo(portfolio.today);
    } else if (value === 'month') {
      const range = monthRange(month);
      setFrom(range.from);
      setTo(range.to);
    } else if (value === 'year') {
      setFrom(portfolio.today.slice(0, 4) + '-01-01');
      setTo(portfolio.today);
    }
  };
  return (
    <section className="panel report-panel">
      <div className="panel-heading">
        <div>
          <h2>{tenant ? 'Tenant statement' : 'Rent reports'}</h2>
          <p>Recorded rent and rental periods · Uganda time</p>
        </div>
      </div>
      <div className={period === 'month' ? 'report-filters monthly-filters' : 'report-filters'}>
        <label className="field">
          Period
          <select value={period} onChange={(e) => shortcut(e.target.value)}>
            <option value="day">{tr('Today')}</option>
            <option value="month">Monthly report</option>
            <option value="year">{tr('This year')}</option>
            <option value="custom">{tr('Custom dates')}</option>
          </select>
        </label>
        {period === 'month' && (
          <label className="field">
            Collection month
            <input
              type="month"
              value={month}
              max={portfolio.today.slice(0, 7)}
              onChange={(e) => {
                const value = e.target.value;
                if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
                setMonth(value);
                const range = monthRange(value);
                setFrom(range.from);
                setTo(range.to);
              }}
            />
          </label>
        )}
        {period !== 'month' && (
          <>
            <label className="field">
              From
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setPeriod('custom');
                  setFrom(e.target.value);
                }}
              />
            </label>
            <label className="field">
              To
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setPeriod('custom');
                  setTo(e.target.value);
                }}
              />
            </label>
          </>
        )}
        <label className="field">
          {tr('Property')}
          <select value={property} onChange={(e) => setProperty(e.target.value)}>
            <option value="">{tr('All properties')}</option>
            {portfolio.properties.map((p: Row) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {tr('Tenant')}
          <select
            value={tenant}
            onChange={(e) => {
              setTenant(e.target.value);
              if (!e.target.value) onTenantClear?.();
            }}
          >
            <option value="">{tr('All tenants')}</option>
            {portfolio.tenants.map((t: Row) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="form-actions report-downloads">
        <a className="secondary" href={`/api/export?${query}`}>
          <Download size={16} />
          {tr('Download CSV')}
        </a>
        <a
          className="secondary"
          href={`/api/reports/pdf?${query}`}
          target="_blank"
          rel="noreferrer"
        >
          <FileText size={16} />
          {tr('Download PDF')}
        </a>
      </div>
      {loading && (
        <p className="muted" role="status">
          Loading report…
        </p>
      )}
      {error && (
        <div className="error" role="alert">
          {tr(error)}
          <button
            className="link"
            onClick={() => {
              setFrom(from);
              setTo(to);
              setError('');
              request(`reports?${query}`)
                .then(setReport)
                .catch((e: Error) => setError(e.message));
            }}
          >
            Retry
          </button>
        </div>
      )}
      {report && !loading && (
        <>
          <section className="collection-summary" aria-label="Rent collected in selected period">
            <div className="collection-total">
              <span className="eyebrow">RENT COLLECTED</span>
              <strong>{cash(report.summary.cash)}</strong>
              <p>
                {report.from} to {report.to}
              </p>
            </div>
            <div>
              <span>Rent records</span>
              <strong>{report.collection.records}</strong>
            </div>
            <div>
              <span>Units with collections</span>
              <strong>{report.collection.units}</strong>
            </div>
          </section>
          <p className="small muted">
            Based on the date cash was received. Vacant rooms add no assumed income. Deposits are
            separate. Advance rent counts in the month received, even when it covers later months.
          </p>
          <div className="reconciliation">
            {[
              ['Billed rent', report.summary?.billed],
              ['Outstanding rent', report.summary?.balance],
              ['Overdue rent', report.summary?.overdue],
              ['Advance credit', report.summary?.credit],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <span>{tr(label)}</span>
                <strong>{cash(Number(value))}</strong>
              </div>
            ))}
          </div>
          <p className="small muted">
            {report.balance_basis ||
              'Cash is filtered by actual payment date. Charges are filtered by due date; balances are their current unpaid amounts, not a historical balance as of the selected end date.'}
          </p>
          <div className="report-grouping">
            <h3>{tr('Income breakdown')}</h3>
            <label className="field">
              Group by
              <select value={grouping} onChange={(e) => setGrouping(e.target.value)}>
                <option value="day">{tr('Day')}</option>
                <option value="month">{tr('Month')}</option>
                <option value="year">{tr('Year')}</option>
                <option value="property">{tr('Property')}</option>
              </select>
            </label>
          </div>
          <div className="reconciliation">
            {((grouping === 'property' ? report.by_property : report[`by_${grouping}`]) || []).map(
              (g: Row) => (
                <div key={g.id || g.period}>
                  <span>{g.name || g.period}</span>
                  <strong>{cash(g.amount)}</strong>
                </div>
              ),
            )}
          </div>
          {report.occupancy && (
            <>
              <h3>{tr('Current occupancy')}</h3>
              <p className="small muted">
                Occupancy today; it may differ from the selected collection period.
              </p>
              <div className="occupancy-report">
                {[
                  ['Total units', report.occupancy.total],
                  ['Occupied', report.occupancy.occupied],
                  ['Vacant', report.occupancy.vacant],
                  ['Unavailable', report.occupancy.unavailable],
                ].map(([label, value]) => (
                  <div key={tr(label)}>
                    <span>{tr(label)}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            </>
          )}
          <h3>{tr('Rent records')}</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{tr('Tenant')}</th>
                  <th>{tr('Property / room')}</th>
                  <th>{tr('Date')}</th>
                  <th>{tr('Amount')}</th>
                  <th>{tr('Status')}</th>
                  <th>{tr('Receipt')}</th>
                </tr>
              </thead>
              <tbody>
                {(report.payments || []).map((p: Row) => {
                  const snapshot =
                    typeof p.snapshot === 'string' ? JSON.parse(p.snapshot) : p.snapshot || {};
                  return (
                    <tr key={p.id}>
                      <td>
                        {snapshot.tenant_name ||
                          p.tenant_name ||
                          portfolio.tenants.find(
                            (t: Row) =>
                              t.id ===
                              portfolio.tenancies.find((n: Row) => n.id === p.tenancy_id)
                                ?.tenant_id,
                          )?.name}
                      </td>
                      <td>
                        {snapshot.property || p.property} / {snapshot.unit || p.unit}
                      </td>
                      <td>{displayDate(p.payment_date)}</td>
                      <td>{cash(p.amount)}</td>
                      <td>
                        <span
                          className={`badge ${p.corrected ? 'warning' : p.reversed ? 'danger' : 'success'}`}
                        >
                          {p.corrected
                            ? 'Corrected — excluded from cash totals'
                            : p.reversed
                              ? 'Historical reversal — excluded'
                              : 'Recorded'}
                        </span>
                      </td>
                      <td>
                        {p.receipt_id && (
                          <a
                            className="link"
                            href={`/api/receipts/${p.receipt_id}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            PDF
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!report.payments?.length && (
              <p className="muted report-empty">{tr('No rent records match these filters.')}</p>
            )}
          </div>
          <h3 className="spaced">{tr('Rent charges and balances')}</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{tr('Tenant / room')}</th>
                  <th>{tr('Period')}</th>
                  <th>{tr('Due')}</th>
                  <th>{tr('Rent')}</th>
                  <th>{tr('Balance')}</th>
                </tr>
              </thead>
              <tbody>
                {(report.charges || []).map((c: Row) => (
                  <tr key={c.id}>
                    <td>
                      {c.tenant_name} · {c.property} / {c.unit}
                    </td>
                    <td>
                      {c.period_start} to {c.period_end}
                    </td>
                    <td>{c.due_date}</td>
                    <td>{cash(c.amount)}</td>
                    <td>{cash(c.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function AccountSettings({ user, request, onUpdated, onSignedOut }: any) {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const submit =
    (path: string, method: string, after: (result: Row) => void) =>
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.currentTarget));
      setBusy(true);
      setError('');
      setMessage('');
      request(path, body, method)
        .then(after)
        .catch((e: Error) => setError(e.message))
        .finally(() => setBusy(false));
    };
  return (
    <div className="settings-grid">
      <section className="panel report-panel">
        <h2>Printer and receipt setup</h2>
        <p className="small muted">
          Choose A4 or 58/80 mm receipt PDFs. Print using your computer or phone’s compatible
          printer service. USB, Wi-Fi and Bluetooth support depends on the installed driver and
          printer model.
        </p>
        <div className="heading-actions" style={{ flexWrap: 'wrap' }}>
          {['A4', '58mm', '80mm'].map((paper) => (
            <a
              key={paper}
              className="secondary"
              href={'/api/printing/test?paper=' + paper}
              target="_blank"
              rel="noreferrer"
            >
              {paper} alignment page
            </a>
          ))}
        </div>
        <p className="small muted">
          Alignment pages help check paper size and print quality. They are not rent receipts and do
          not create financial records.
        </p>
      </section>
      <section className="panel report-panel">
        <h2>{tr('Account details')}</h2>
        <p className="small muted">Email: {user.email}</p>
        <form
          onSubmit={submit('profile', 'PUT', (result) => {
            onUpdated(result);
            setMessage('Profile updated.');
          })}
        >
          <Input label="Your full name" name="name" value={user.name} />
          <Input
            label="Estate name (receipt header)"
            name="estate_name"
            value={user.estate_name || user.name}
          />
          <Input label="Telephone" name="phone" value={user.phone} type="tel" />
          <button className="primary" disabled={busy}>
            {tr('Save profile')}
          </button>
        </form>
        <h3 className="spaced">{tr('Your records')}</h3>
        <a className="secondary" href="/api/account/export">
          <Download size={16} />
          {tr('Export my account data')}
        </a>
      </section>
      <section className="panel report-panel">
        <h2>{tr('Change password')}</h2>
        <form
          onSubmit={submit('password', 'POST', () => {
            setMessage('Password changed. Sign in again with your new password.');
            onSignedOut();
          })}
        >
          <Input
            label="Current password"
            name="current_password"
            type="password"
            autoComplete="current-password"
          />
          <Input
            label="New password"
            name="new_password"
            type="password"
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
          />
          <p className="small muted">
            Use at least 12 characters. Changing your password signs out your existing sessions.
          </p>
          <button className="primary" disabled={busy}>
            {tr('Change password')}
          </button>
        </form>
      </section>
      {error && (
        <div className="error" role="alert">
          {tr(error)}
        </div>
      )}
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      <section className="panel report-panel settings-privacy">
        <ShieldCheck size={22} />
        <h2>{tr('Privacy and security')}</h2>
        <p>
          <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
            Read Nyumba’s privacy notice
          </a>
        </p>
        <p>
          Tenant details are used for tenancy and rent record keeping. Collect only information you
          need and have a lawful reason to hold. Private identity documents are stored with the
          tenant’s permission. Documents never appear on rent receipts.
        </p>
        <p className="small muted">
          Contact your administrator for account support. Use tenant controls to manage personal
          details. Rent records and receipts are retained as auditable records. Amounts are in
          Ugandan shillings (UGX); dates use Uganda time.
        </p>
      </section>
    </div>
  );
}

export function VerificationRequest({ request, email }: { request: Request; email: string }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  return (
    <div className="verification-request">
      <button
        className="link"
        onClick={() => {
          setOpen(!open);
          setError('');
          setMessage('');
        }}
      >
        Resend verification email
      </button>
      {open && (
        <form
          className="business-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            setError('');
            setMessage('');
            try {
              const r = await request('verification/request', body);
              setMessage(r.message);
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="small muted">
            If you have not verified your account, request a new verification link.
          </p>
          <Input
            label="Email address"
            name="email"
            type="email"
            value={email}
            autoComplete="email"
          />
          <button className="secondary" disabled={busy}>
            {busy ? 'Sending…' : 'Send verification link'}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function Recovery({
  request,
  token,
  onDone,
}: {
  request: Request;
  token: string;
  onDone: () => void;
}) {
  const [stage, setStage] = useState(token ? 'reset' : 'request');
  const [activeToken, setActiveToken] = useState(token);
  const [email, setEmail] = useState(
    () => new URLSearchParams(window.location.search).get('email') || '',
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <div>
      <h2>
        {stage === 'request'
          ? 'Forgot your password?'
          : activeToken
            ? 'Choose a new password'
            : 'Reset your password'}
      </h2>
      <p className="small muted">
        {stage === 'request'
          ? 'We’ll send an eight-digit code to your registered email address.'
          : activeToken
            ? 'Create a new password to secure your account.'
            : 'Enter the eight-digit code from your email and choose a new password. Codes expire after 30 minutes.'}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const body: Row = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          setError('');
          try {
            if (stage === 'request') {
              await request('recovery/request', { email });
              setStage('reset');
            } else {
              if (body.new_password !== body.confirm_password)
                throw Error('Passwords do not match.');
              await request('recovery/reset', {
                ...body,
                email,
                ...(activeToken ? { token: activeToken } : {}),
              });
              onDone();
            }
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field">
          <span>Email address</span>
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {stage === 'reset' && (
          <>
            {!activeToken && (
              <Input
                label="8-digit reset code"
                name="code"
                inputMode="numeric"
                pattern="[0-9]{8}"
                minLength={8}
                maxLength={8}
              />
            )}
            <Input
              label="New password"
              name="new_password"
              type="password"
              minLength={12}
              maxLength={128}
            />
            <Input
              label="Confirm new password"
              name="confirm_password"
              type="password"
              minLength={12}
              maxLength={128}
            />
          </>
        )}
        {error && (
          <div className="error" role="alert">
            {tr(error)}
          </div>
        )}
        <button className="primary wide" disabled={busy}>
          {busy ? 'Please wait...' : stage === 'request' ? 'Send reset code' : 'Save new password'}
        </button>
      </form>
      {stage === 'reset' && (
        <button
          className="link spaced"
          disabled={busy}
          onClick={() => {
            setStage('request');
            setActiveToken('');
            setError('');
          }}
        >
          Resend code
        </button>
      )}
      <button className="link spaced" onClick={onDone}>
        Back to sign in
      </button>
    </div>
  );
}
