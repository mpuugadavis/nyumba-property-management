import { PasswordInput } from './password-input';
import { displayDate } from '../shared/display.mjs';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { startMonitoring, reportRenderError } from './monitoring';
import {
  ArrowDownLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  CircleHelp,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  X,
  Bell,
  Download,
  Printer,
  Settings,
  CalendarDays,
  CreditCard,
} from 'lucide-react';
import './style.css';
import './interface.css';
import { LandingPage } from './landing';
import { PlansBilling, SponsorPlacement, DashboardSms } from './plans';
import { StorageUsage } from './storage';
import { OfflineHub } from './offline';
import { isNyumbaAndroid, shouldShowLanding } from './site-entry';
import { TenantAccess, TenantWorkspace, LandlordTenantAccess } from './tenant-portal';
import { TenantDeletion } from './tenant-lifecycle';
import { AdminWorkspace } from './admin-recovery';
import { Deposits, OpeningImport } from './business';
import { t as tr, usePreferences, Preferences, TenantDocuments, ReceiptDelivery } from './i18n';
import {
  EntityEditor,
  TenancyAction,
  Reports,
  AccountSettings,
  Recovery,
  VerificationRequest,
} from './workflows';

type Row = Record<string, any>;
type Portfolio = {
  subscription: Row;
  properties: Row[];
  units: Row[];
  tenants: Row[];
  tenancies: Row[];
  payments: Row[];
  charges: Row[];
  summary: Row;
  today: string;
};
const ugx = (n: number) =>
  new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(n || 0);
const money = (n: number) => `UGX ${ugx(n)}`;
// Android can reclaim the app process between submitting rent and receiving its receipt.
// Keep that request identity in private WebView storage so resuming cannot silently resend it.
const rentDraftStorage = /NyumbaAndroid\/1/.test(navigator.userAgent)
  ? localStorage
  : sessionStorage;
async function api(path: string, body?: Row, method = 'POST') {
  const response = await fetch(
    `/api/${path}`,
    body === undefined
      ? {}
      : {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const result = await response
    .json()
    .catch(() => ({ error: 'The server returned an unreadable response. Please retry.' }));
  if (!response.ok)
    throw Object.assign(new Error(result.error || 'Request failed'), { status: response.status });
  return result;
}
function Mark() {
  return (
    <span className="brand-mark">
      <svg width="25" height="25" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M3 11 12 3l9 8M6 9v11h5v-6h3v6h4V9"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function Field({ label, name, type = 'text', required = true, defaultValue, ...rest }: any) {
  return (
    <label className="field">
      {tr(label)}
      {type === 'password' ? (
        <PasswordInput name={name} required={required} defaultValue={defaultValue} {...rest} />
      ) : (
        <input name={name} type={type} required={required} defaultValue={defaultValue} {...rest} />
      )}
    </label>
  );
}
function Select({ label, name, children, ...rest }: any) {
  return (
    <label className="field">
      {tr(label)}
      <select name={name} aria-label={label} required {...rest}>
        {children}
      </select>
    </label>
  );
}

function App() {
  usePreferences();
  const [autoPeriod, setAutoPeriod] = useState(true);
  const [rentEdit, setRentEdit] = useState(false);
  const [showDeletedTenants, setShowDeletedTenants] = useState(false);
  const [user, setUser] = useState<Row | null>(null);
  const [loginRole, setLoginRole] = useState(
    new URLSearchParams(window.location.search).get('role') === 'tenant' ? 'tenant' : 'landlord',
  );
  const [verificationEmail, setVerificationEmail] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [register, setRegister] = useState(
    new URLSearchParams(window.location.search).get('view') === 'register',
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Portfolio | null>(null);
  const [page, setPage] = useState('Overview');
  const [modal, setModal] = useState('');
  const [sidebar, setSidebar] = useState(false);
  const [query, setQuery] = useState('');
  const [tenantFilter, setTenantFilter] = useState('all');
  const [tenantSort, setTenantSort] = useState('name');
  const [receipt, setReceipt] = useState<Row | null>(null);
  const [preview, setPreview] = useState<Row | null>(null);
  const [payment, setPayment] = useState<Row | null>(null);
  const [paper, setPaper] = useState('A4');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantMatches, setTenantMatches] = useState<Row[]>([]);
  const [selectedRental, setSelectedRental] = useState<Row | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [editItem, setEditItem] = useState<Row | null>(null);
  const [editKind, setEditKind] = useState('');
  const [reportTenant, setReportTenant] = useState('');
  const [pendingDraft, setPendingDraft] = useState<Row | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get('reset_token') || '',
  );
  const [config, setConfig] = useState<Row | null>(null);
  const [startupError, setStartupError] = useState('');
  const dialogRef = useRef<HTMLElement | null>(null);
  const activeBeforeDialog = useRef<HTMLElement | null>(null);
  const refresh = async () => setData(await api('portfolio'));
  const startup = async () => {
    setLoaded(false);
    setStartupError('');
    try {
      const u = await api('me');
      setUser(u);
      if (!u.is_admin && u.role !== 'tenant') await refresh();
    } catch (e: any) {
      if (e.status !== 401)
        setStartupError(
          e.message || 'Unable to connect to Nyumba. Check your connection and retry.',
        );
    } finally {
      setLoaded(true);
    }
  };
  useEffect(() => {
    void startup();
    api('config')
      .then(setConfig)
      .catch(() => {});
    const token = new URLSearchParams(window.location.search).get('verify_token');
    if (token)
      api('verify-email', { token })
        .then((r) => {
          setNotice(r.message || 'Email verified. Please sign in.');
          window.history.replaceState({}, '', window.location.pathname);
        })
        .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!user) {
      setPendingDraft(null);
      return;
    }
    try {
      const raw = rentDraftStorage.getItem(`nyumba-rent-draft-${user.id}`);
      const draft = raw ? JSON.parse(raw) : null;
      if (draft) draft.submitted = draft.submitted !== false;
      setPendingDraft(draft);
    } catch {
      setNotice(
        'Saved draft recovery is unavailable in this browser. Keep this page open until the receipt is shown.',
      );
    }
  }, [user?.id]);
  useEffect(() => {
    if (!modal) return;
    activeBeforeDialog.current = document.activeElement as HTMLElement;
    const dialog = dialogRef.current;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = dialog?.querySelector<HTMLElement>(
      'input:not([disabled]),select:not([disabled]),button:not([disabled]),a[href]',
    );
    first?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const nodes = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
        ),
      ).filter((n) => n.getClientRects().length);
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === nodes[0] || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        nodes.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
        event.preventDefault();
        nodes[0].focus();
      }
    };
    document.addEventListener('keydown', handle);
    return () => {
      document.removeEventListener('keydown', handle);
      document.body.style.overflow = oldOverflow;
      activeBeforeDialog.current?.focus();
    };
  }, [modal]);
  useEffect(() => {
    if (modal !== 'Record rent received' || tenantSearch.trim().length < 2 || selectedRental) {
      setTenantMatches([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    setSearchError('');
    const timer = setTimeout(() => {
      api(`tenants/search?q=${encodeURIComponent(tenantSearch.trim())}`)
        .then((result) => {
          if (active) setTenantMatches(result.tenants);
        })
        .catch((e) => {
          if (active) setSearchError(e.message);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tenantSearch, modal, selectedRental]);
  const close = () => {
    setModal('');
    setError('');
    setPreview(null);
    setPayment(null);
    setTenantSearch('');
    setTenantMatches([]);
    setSelectedRental(null);
    setPeriodStart('');
    setPeriodEnd('');
    setSearchError('');
  };
  const open = (name: string) => {
    setRentEdit(false);
    close();
    setModal(name === 'Record rent received' && pendingDraft ? 'Pending rent record' : name);
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      const expiredMessage = pendingDraft
        ? 'Your session expired. Sign in again to continue. Your pending rent record can be resumed.'
        : 'Your session expired. Sign in again to continue.';
      setError(e.status === 401 && user ? expiredMessage : e.message);
      if (e.status === 401 && user) {
        close();
        setUser(null);
        setData(null);
        setError(expiredMessage);
      }
    } finally {
      setBusy(false);
    }
  };
  const formBody = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const body: Row = Object.fromEntries(data);
    const unitIds = data.getAll('unit_ids').map(String).filter(Boolean);
    if (unitIds.length) body.unit_ids = unitIds;
    return body;
  };
  const create = (kind: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = formBody(e.currentTarget);
    if (body.rent) body.rent = Number(body.rent);
    if (body.frequency) body.frequency = Number(body.frequency);
    void act(async () => {
      const result = await api(kind, body);
      if ((kind === 'tenants' && result.tenancy_id) || kind === 'tenancies') {
        await refresh().catch(() =>
          setNotice('Tenant saved. Refresh the properties when the connection returns.'),
        );
        close();
        try {
          await startCashRecord(result.tenancy_id || result.id);
        } catch {
          setNotice(
            'Tenant and room saved. Open the tenant card to record cash when the connection returns.',
          );
        }
        return;
      }
      await refresh();
      close();
      setNotice('Saved to your records.');
    });
  };
  const startCashRecord = async (id: string) => {
    if (pendingDraft) {
      open('Record rent received');
      setNotice('Complete the pending cash record first; the new tenant and room are saved.');
      return;
    }
    const rental = await api('tenancies/' + id + '/rent-context');
    open('Record rent received');
    setSelectedRental(rental);
    setTenantSearch(rental.tenant_name);
    // Show the billing-period dates by default so historical rent can be entered accurately.
    // Automatic calculation remains available as an explicit option.
    setAutoPeriod(false);
    setPeriodStart(rental.suggested_period_start);
    setPeriodEnd(rental.suggested_period_end);
  };
  const showReceipt = (id: string) =>
    void act(async () => {
      setReceipt(await api(`receipts/${id}`));
      open('Receipt');
    });
  const filter = (r: Row) => JSON.stringify(r).toLowerCase().includes(query.toLowerCase());
  const openEditor = (kind: string, item: Row) => {
    open(`Edit ${kind === 'properties' ? 'property' : kind === 'units' ? 'unit' : 'tenant'}`);
    setEditKind(kind);
    setEditItem(item);
  };
  const openTenancy = (mode: string, item: Row) => {
    open(mode === 'end' ? 'Move out tenant' : 'Change rent');
    setEditItem(item);
  };
  const saved = async () => {
    await refresh();
    close();
    setNotice('Changes saved. Historical receipts have been preserved.');
  };
  const rememberDraft = (draft: Row) => {
    if (!user) return;
    try {
      rentDraftStorage.setItem(`nyumba-rent-draft-${user.id}`, JSON.stringify(draft));
      setPendingDraft(draft);
    } catch {
      throw new Error(
        'Cannot save the request identity in this browser. Enable browser storage before recording rent.',
      );
    }
  };
  const clearDraft = () => {
    if (user) rentDraftStorage.removeItem(`nyumba-rent-draft-${user.id}`);
    setPendingDraft(null);
  };
  const resumeDraft = () =>
    void act(async () => {
      if (!pendingDraft) return;
      const draft = pendingDraft;
      close();
      setModal('Pending rent record');
      setSelectedRental(draft.rental);
      setTenantSearch(draft.rental.tenant_name);
      setAutoPeriod(draft.body.auto_period !== false && Number(draft.rental.frequency) === 1);
      setPeriodStart(draft.body.period_start || '');
      setPeriodEnd(draft.body.period_end || '');
      setPayment(draft.body);
      try {
        const existing = await api(
          `payments/requests/${encodeURIComponent(draft.body.request_key)}`,
        );
        setReceipt(existing);
        setModal('Receipt');
        clearDraft();
        await refresh().catch(() =>
          setNotice('Receipt recovered. Properties refresh failed; retry from the overview.'),
        );
      } catch (e: any) {
        if (e.status !== 404) throw e;
        const checked = await api('payments/preview', draft.body);
        setPreview(checked);
        setModal('Record rent received');
      }
    });

  if (!loaded) return <div className="loading">Opening Nyumba…</div>;
  if (startupError)
    return (
      <div>
        <div>
          <p role="alert">{startupError}</p>
          <button className="primary" onClick={() => void startup()}>
            Retry connection
          </button>
        </div>
        <OfflineHub />
      </div>
    );
  if (!user)
    return (
      <div className="auth-shell">
        <section className="auth-story">
          <div className="brand">
            <Mark />
            Nyumba
          </div>
          <div>
            <span className="eyebrow light">{tr('BUILT AROUND YOUR PEACE OF MIND')}</span>
            <h1>
              A clearer view
              <br />
              of the place
              <br />
              you’ve built.
            </h1>
            <p>
              Properties, tenants and rent.
              <br />
              One calm place to manage it all.
            </p>
          </div>
          <div className="auth-footer">
            <ShieldCheck size={19} /> Made for landlords in Uganda <span>UGX · Kampala time</span>
          </div>
        </section>
        <section className="auth-form">
          <div className="mobile-brand">
            <Mark />
            Nyumba
          </div>
          {!isNyumbaAndroid(navigator.userAgent) && (
            <a className="auth-website-link" href="/">
              ← Back to Nyumba website
            </a>
          )}
          <span className="eyebrow">{tr('YOUR PROPERTIES. YOUR PEACE OF MIND.')}</span>
          {!resetToken && (
            <div className="tenant-role-switch" aria-label="Account type">
              <button
                type="button"
                className={loginRole === 'landlord' ? 'primary' : 'secondary'}
                onClick={() => {
                  setLoginRole('landlord');
                  setRecoveryMode(false);
                }}
              >
                Landlord
              </button>
              <button
                type="button"
                className={loginRole === 'tenant' ? 'primary' : 'secondary'}
                onClick={() => {
                  setLoginRole('tenant');
                  setRecoveryMode(false);
                  setRegister(false);
                }}
              >
                Tenant
              </button>
            </div>
          )}
          {loginRole === 'tenant' && !resetToken ? (
            <TenantAccess
              request={api}
              onLogin={(u) => {
                setUser(u);
                setData(null);
                setError('');
              }}
            />
          ) : recoveryMode || resetToken ? (
            <Recovery
              request={api}
              token={resetToken}
              onDone={() => {
                setRecoveryMode(false);
                setRegister(false);
                setResetToken('');
                window.history.replaceState({}, '', window.location.pathname);
              }}
            />
          ) : (
            <>
              {' '}
              <h2>{register ? 'Make room for simpler management.' : 'Welcome home.'}</h2>
              <p className="muted">
                {register
                  ? 'Create your landlord account to begin.'
                  : 'Sign in to look after your properties.'}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const body = formBody(e.currentTarget);
                  setVerificationEmail(String(body.email || ''));
                  if (register && body.password !== body.confirm_password) {
                    setError('The passwords do not match. Enter the same password in both fields.');
                    return;
                  }
                  void act(async () => {
                    const u = await api(register ? 'register' : 'login', body);
                    if (u.verification_required) {
                      setNotice(
                        u.message || 'Check your email to verify your account before signing in.',
                      );
                      setRegister(false);
                      return;
                    }
                    setUser(u);
                    if (!u.is_admin && u.role !== 'tenant') await refresh();
                  });
                }}
              >
                {register && (
                  <>
                    <Field label="Your full name" name="name" autoComplete="name" />
                    <Field
                      label="Estate name (receipt header)"
                      name="estate_name"
                      maxLength={160}
                    />
                    <Field
                      label="Telephone"
                      name="phone"
                      type="tel"
                      placeholder="+256…"
                      autoComplete="tel"
                    />
                  </>
                )}
                <Field label="Email address" name="email" type="email" autoComplete="email" />
                <Field
                  label="Password"
                  name="password"
                  type="password"
                  minLength={12}
                  maxLength={128}
                  autoComplete={register ? 'new-password' : 'current-password'}
                />
                {register && (
                  <Field
                    label="Confirm password"
                    name="confirm_password"
                    type="password"
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                )}
                {register && (
                  <p className="small muted">
                    Use 12–128 characters. Choose a password you do not use for another account.
                  </p>
                )}
                {error && (
                  <div className="error" role="alert">
                    {tr(error)}
                  </div>
                )}
                <button className="primary wide" disabled={busy}>
                  {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
                  <ArrowRight size={17} />
                </button>
              </form>
              {notice && (
                <div className="notice" role="status">
                  {tr(notice)}
                </div>
              )}
              {!register && (
                <button
                  className="link"
                  onClick={() => {
                    setRecoveryMode(true);
                    setError('');
                  }}
                >
                  Forgot password?
                </button>
              )}
              {!register && config?.recovery_available === false && (
                <p className="small muted">
                  Password recovery is temporarily unavailable. Contact your administrator if you
                  need help signing in.
                </p>
              )}
              {config?.email_verification_required !== false && (
                <VerificationRequest request={api} email={verificationEmail} />
              )}
              <p className="small">
                {register ? 'Already have an account?' : 'New to Nyumba?'}{' '}
                <button
                  className="link"
                  onClick={() => {
                    setRegister(!register);
                    setError('');
                  }}
                >
                  {register ? 'Sign in' : 'Create an account'}
                </button>
              </p>
            </>
          )}
        </section>
      </div>
    );
  if (user.role === 'tenant')
    return (
      <TenantWorkspace
        request={api}
        onLogout={() => {
          setUser(null);
          setData(null);
          setLoginRole('tenant');
        }}
      />
    );
  if (user.is_admin)
    return (
      <AdminWorkspace
        onLogout={() =>
          void act(async () => {
            await api('logout', {});
            setUser(null);
            setData(null);
          })
        }
      />
    );
  if (!data)
    return (
      <div className="loading">
        <div>
          <p role="status">{error || 'Loading your properties…'}</p>
          <button className="primary" onClick={() => void act(refresh)}>
            Retry
          </button>
          <button
            className="secondary"
            onClick={() => {
              setUser(null);
              setData(null);
            }}
          >
            Return to sign in
          </button>
        </div>
      </div>
    );
  const d = data;
  const currentTenancies = d.tenancies.filter(
    (t) => t.start_date <= d.today && (!t.end_date || t.end_date > d.today),
  );
  const tenantName = (id: string) => d.tenants.find((t) => t.id === id)?.name || 'Tenant';
  const tenancyLabel = (t: Row) =>
    `${tenantName(t.tenant_id)} · ${d.units.find((u) => u.id === t.unit_id)?.number || ''}`;
  const propertyName = (id: string) => d.properties.find((p) => p.id === id)?.name || '';
  const nav = [
    { name: 'Overview', icon: LayoutDashboard },
    { name: 'Properties', icon: Building2 },
    { name: 'Tenants', icon: Users },
    { name: 'Rent records', icon: Wallet },
    { name: 'Receipts', icon: ReceiptText },
    { name: 'Reports', icon: FileText },
    { name: 'Deposits', icon: Wallet },
    { name: 'Opening balances / import', icon: FileText },
    { name: 'Plans & Billing', icon: CreditCard },
  ];
  const overdue = d.charges.filter((c) => c.balance > 0 && c.due_date < d.today);
  const nextDue = d.tenancies
    .map<Row>((t) => {
      const last = d.charges
        .filter((c) => c.tenancy_id === t.id)
        .sort((a, b) => b.period_start.localeCompare(a.period_start))[0];
      return { ...t, due: last?.period_end || t.billing_start };
    })
    .filter((t) => (!t.end_date || t.due < t.end_date) && t.due >= d.today)
    .sort((a, b) => a.due.localeCompare(b.due));
  const heading: Row = {
    Overview: 'Your properties, at a glance.',
    Properties: 'Properties',
    Tenants: 'Tenants',
    'Rent records': 'Rent records',
    Receipts: 'Receipts',
    Reports: 'Reports',
    Notifications: 'Notifications',
    Settings: 'Settings',
    'Plans & Billing': 'Plans & Billing',
    Administration: 'Your system, at a glance.',
    Deposits: 'Deposits',
    'Opening balances / import': 'Opening balances & imports',
  };
  const descriptions: Row = {
    Properties: 'Manage your properties, units and monthly rent rates.',
    Tenants: 'Keep tenant details, rental arrangements and balances together.',
    'Rent records': 'Review cash received and the rental periods it covers.',
    Receipts: 'Find, download and share your saved rent receipts.',
    Reports: 'Review rent income, balances and tenant statements.',
    Notifications: 'Review upcoming rent dates and items that need attention.',
    Settings: 'Manage your account, appearance, printing and offline access.',
    Deposits: 'Record deposits held, adjustments and amounts returned.',
    'Opening balances / import': 'Bring existing tenants and balances into Nyumba.',
    'Plans & Billing': 'Manage your plan, allowances and subscription history.',
  };
  const paymentRows = (rows: Row[]) => (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr('Tenant / unit')}</th>
            <th>{tr('Payment date')}</th>
            <th>{tr('Method')}</th>
            <th>{tr('Amount')}</th>
            <th>{tr('Status')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const t = d.tenancies.find((t) => t.id === p.tenancy_id)!;
            return (
              <tr key={p.id}>
                <td>
                  <strong>{tenantName(t.tenant_id)}</strong>
                  <span className="subtext">
                    Unit {d.units.find((u) => u.id === t.unit_id)?.number}
                  </span>
                </td>
                <td>{displayDate(p.payment_date)}</td>
                <td>
                  <span className="cash-dot" /> Cash
                </td>
                <td className="amount">{money(p.amount)}</td>
                <td>
                  <span
                    className={`badge ${p.corrected ? 'warning' : p.reversed ? 'danger' : 'success'}`}
                  >
                    {p.corrected ? 'Corrected' : p.reversed ? 'Reversed' : 'Recorded'}
                  </span>
                </td>
                <td>
                  <button
                    className="icon-button"
                    title="View receipt"
                    onClick={() => showReceipt(p.receipt_id)}
                  >
                    <ChevronRight size={18} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && (
        <Empty
          title="No rent records yet"
          text="Your manual rent records will appear here, with a receipt for every payment."
          action="Record rent received"
          onClick={() => open('Record rent received')}
        />
      )}
    </div>
  );
  const metrics = (
    <div className="metrics">
      {[
        {
          label: 'Rent received',
          value: money(d.summary.cash),
          note: 'Cash recorded · all time',
          icon: Wallet,
          tone: 'green',
        },
        {
          label: 'Tenants with outstanding rent',
          value: String(d.summary.outstanding_tenants || 0),
          note: 'View and sort these tenants separately',
          icon: CalendarDays,
          tone: 'amber',
        },
        {
          label: 'Occupancy',
          value: `${d.summary.occupancy}%`,
          note: `${d.summary.occupied} occupied · ${d.summary.vacant} vacant`,
          icon: Home,
          tone: 'blue',
        },
        {
          label: 'Your properties',
          value: String(d.properties.filter((p) => !p.deleted_at).length),
          note: `Rental units: ${d.units.filter((u) => !d.properties.find((p) => p.id === u.property_id)?.deleted_at).length}`,
          icon: Building2,
          tone: 'green',
        },
      ].map((m) => (
        <article className="metric" key={m.label}>
          <div className="metric-top">
            {tr(m.label)}
            <span className={`metric-icon ${m.tone}`}>
              <m.icon size={18} />
            </span>
          </div>
          <div className="metric-value">{m.value}</div>
          <p>{m.note}</p>
          {m.label === 'Tenants with outstanding rent' && (
            <button
              className="link"
              style={{ marginTop: 10 }}
              onClick={() => {
                setPage('Tenants');
                setTenantFilter('outstanding');
                setTenantSort('balance');
                setShowDeletedTenants(true);
                setQuery('');
              }}
            >
              View tenants
            </button>
          )}
        </article>
      ))}
    </div>
  );
  return (
    <div className="app-shell">
      <a className="workspace-skip" href="#workspace-content">
        Skip to content
      </a>
      {sidebar && (
        <button className="scrim" aria-label="Close menu" onClick={() => setSidebar(false)} />
      )}
      <aside inert={Boolean(modal)} className={sidebar ? 'sidebar shown' : 'sidebar'}>
        <div className="brand">
          <Mark />
          Nyumba
        </div>
        <div className="workspace">
          <span className="workspace-icon">
            <Building2 size={18} />
          </span>
          <div>
            <strong>{tr('My properties')}</strong>
            <small>{tr('Landlord workspace')}</small>
          </div>
          <span className="tiny-badge">{tr('UG')}</span>
        </div>
        <span className="nav-label">{tr('MANAGE')}</span>
        <nav>
          {nav.map((n) => (
            <button
              key={tr(n.name)}
              className={page === n.name ? 'active' : ''}
              aria-current={page === n.name ? 'page' : undefined}
              onClick={() => {
                setPage(n.name);
                setQuery('');
                setSidebar(false);
              }}
            >
              <n.icon size={19} />
              {tr(n.name)}
              {page === n.name && <span className="nav-active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            onClick={() => {
              setPage('Notifications');
              setSidebar(false);
            }}
          >
            <Bell size={18} />
            {tr('Notifications')}{' '}
            {overdue.length > 0 && <span className="nav-count">{overdue.length}</span>}
          </button>
          <button
            onClick={() => {
              setPage('Settings');
              setSidebar(false);
            }}
          >
            <Settings size={18} />
            {tr('Settings')}
          </button>
          <div className="help-card">
            <CircleHelp size={21} />
            <strong>{tr('A little peace of mind.')}</strong>
            <p>
              Keep your records together.
              <br />
              Make more room for life.
            </p>
            <button onClick={() => open('About Nyumba')}>
              {tr('About Nyumba')}
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="user">
            <span className="avatar">{user.name.slice(0, 1)}</span>
            <div>
              <strong>{user.name}</strong>
              <small>{tr('Landlord')}</small>
            </div>
            <button
              className="icon-button"
              title={tr('Sign out')}
              onClick={() =>
                void act(async () => {
                  await api('logout', {});
                  setUser(null);
                  setData(null);
                })
              }
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell" inert={Boolean(modal)}>
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setSidebar(true)}
            >
              <Menu size={20} />
            </button>
            <span className="breadcrumb-root">{tr('My properties')}</span>
            <ChevronRight size={14} />
            <strong>{page}</strong>
          </div>
          <div className="top-right">
            <button className="workspace-plan-link" onClick={() => setPage('Plans & Billing')}>
              <CreditCard size={14} />
              {d.subscription.name}
            </button>
            <span className="country">
              <span /> Uganda · UGX
            </span>
            <button
              className="icon-button"
              title="Notifications"
              onClick={() => setPage('Notifications')}
            >
              <Bell size={19} />
            </button>
            <span className="avatar small-avatar">{user.name.slice(0, 1)}</span>
          </div>
        </header>
        <main id="workspace-content" tabIndex={-1}>
          <div className={page === 'Overview' ? 'page-heading workspace-welcome' : 'page-heading'}>
            <div>
              <span className="eyebrow">
                {page === 'Overview'
                  ? `WELCOME BACK, ${user.name.split(' ')[0].toUpperCase()}`
                  : page === 'Administration'
                    ? 'SYSTEM ADMINISTRATION'
                    : 'YOUR LANDLORD WORKSPACE'}
              </span>
              <h1>{tr(heading[page])}</h1>
              <p className="muted">
                {page === 'Overview'
                  ? 'A little clarity for everything you’re building.'
                  : page === 'Administration'
                    ? 'Monitor landlord accounts, service health and performance.'
                    : descriptions[page]}
              </p>
            </div>
            <div className="heading-actions">
              {page === 'Overview' && (
                <span className="date-pill">
                  <CalendarDays size={15} />
                  {displayDate(d.today)}
                </span>
              )}
              {['Overview', 'Properties', 'Tenants', 'Rent records'].includes(page) && (
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      page === 'Properties'
                        ? 'Add property'
                        : page === 'Tenants'
                          ? 'Add tenant'
                          : 'Record rent received',
                    )
                  }
                >
                  <Plus size={17} />
                  {tr(
                    page === 'Properties'
                      ? 'Add property'
                      : page === 'Tenants'
                        ? 'Add tenant'
                        : 'Record rent received',
                  )}
                </button>
              )}
            </div>
          </div>
          {error && !modal && (
            <div className="error" role="alert">
              {tr(error)}
            </div>
          )}
          {page === 'Deposits' && <Deposits request={api} refresh={refresh} />}
          {page === 'Opening balances / import' && (
            <OpeningImport request={api} refresh={refresh} />
          )}
          {notice && (
            <div className="notice" role="status">
              <Check size={16} />
              {tr(notice)}
              <button
                className="icon-button"
                title="Dismiss"
                aria-label="Dismiss notification"
                onClick={() => setNotice('')}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {pendingDraft && modal !== 'Record rent received' && (
            <div className="notice">
              <FileText size={17} />
              <span>
                A rent record is waiting to be checked. Resume it to avoid entering it twice.
              </span>
              <button className="link" onClick={resumeDraft}>
                Resume record
              </button>
              {!pendingDraft.submitted && (
                <button
                  className="link"
                  onClick={() => {
                    clearDraft();
                    setNotice('Unsubmitted draft discarded.');
                  }}
                >
                  Discard unsaved draft
                </button>
              )}
            </div>
          )}
          {page === 'Overview' && (
            <>
              {metrics}
              <DashboardSms onManage={() => setPage('Plans & Billing')} />
              <StorageUsage />
              <div className="overview-grid">
                <section className="panel portfolio-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>{tr('Your properties')}</h2>
                      <p>{tr('The bigger picture, one property at a time.')}</p>
                    </div>
                    <button className="link" onClick={() => setPage('Properties')}>
                      {tr('View all')}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  {!d.properties.filter((p) => !p.deleted_at).length ? (
                    <Empty
                      title="Your next chapter starts here"
                      text="Add your first property, then its units and tenants. We’ll help you keep track of the rest."
                      action="Add your first property"
                      onClick={() => open('Add property')}
                    />
                  ) : (
                    d.properties
                      .filter((p) => !p.deleted_at)
                      .slice(0, 3)
                      .map((p, i) => {
                        const units = d.units.filter((u) => u.property_id === p.id);
                        const occupied = units.filter((u) =>
                          currentTenancies.some((t) => t.unit_id === u.id),
                        ).length;
                        return (
                          <div className="property-row" key={p.id}>
                            <span className={`property-art art-${i % 3}`}>
                              <Building2 size={26} />
                            </span>
                            <div className="property-row-info">
                              <strong>{p.name}</strong>
                              <small>
                                {p.district} · {units.length}{' '}
                                {units.length === 1 ? 'unit' : 'units'}
                              </small>
                            </div>
                            <div className="occupancy-mini">
                              <strong>
                                {units.length ? Math.round((occupied / units.length) * 100) : 0}%{' '}
                                <span>{tr('occupied')}</span>
                              </strong>
                              <div className="progress">
                                <span
                                  style={{
                                    width: `${units.length ? (occupied / units.length) * 100 : 0}%`,
                                  }}
                                />
                              </div>
                            </div>
                            <button
                              className="icon-button"
                              title="Manage properties"
                              onClick={() => setPage('Properties')}
                            >
                              <ChevronRight size={18} />
                            </button>
                          </div>
                        );
                      })
                  )}
                  <div className="portfolio-footer">
                    <ShieldCheck size={16} /> Your properties. Always in perspective.
                  </div>
                </section>
                <section className="due-card">
                  <div className="due-top">
                    <span className="eyebrow">{tr('NEEDS YOUR ATTENTION')}</span>
                    <CalendarDays size={21} />
                  </div>
                  <h2>
                    {d.summary.outstanding_tenants
                      ? d.summary.outstanding_tenants +
                        ' ' +
                        (d.summary.outstanding_tenants === 1 ? 'tenant has' : 'tenants have') +
                        ' an unpaid rent balance.'
                      : 'No tenants have unpaid rent.'}
                  </h2>
                  <p>
                    Review tenants with unpaid balances separately, ordered by the amount remaining.
                  </p>
                  <button
                    onClick={() => {
                      setPage('Tenants');
                      setTenantFilter('outstanding');
                      setTenantSort('balance');
                      setShowDeletedTenants(true);
                      setQuery('');
                    }}
                  >
                    View tenants with balances <ArrowRight size={17} />
                  </button>
                  <span className="due-decoration" aria-hidden="true">
                    ⌂
                  </span>
                </section>
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{tr('Recent rent records')}</h2>
                    <p>{tr('Every collection, clearly recorded.')}</p>
                  </div>
                  <button className="link" onClick={() => setPage('Rent records')}>
                    {tr('View all records')}
                    <ArrowRight size={15} />
                  </button>
                </div>
                {paymentRows(d.payments.slice(0, 5))}
              </section>
            </>
          )}
          {page === 'Properties' && (
            <>
              <div className="section-toolbar">
                <p>
                  {d.properties.filter((p) => !p.deleted_at).length}{' '}
                  {d.properties.filter((p) => !p.deleted_at).length === 1
                    ? 'property'
                    : 'properties'}{' '}
                  ·{' '}
                  {
                    d.units.filter(
                      (u) => !d.properties.find((p) => p.id === u.property_id)?.deleted_at,
                    ).length
                  }{' '}
                  units
                </p>
                <div>
                  <button className="secondary" onClick={() => open('Add unit')}>
                    <Plus size={16} />
                    {tr('Add unit')}
                  </button>
                  <button className="secondary" onClick={() => open('Assign tenancy')}>
                    {tr('Assign tenancy')}
                  </button>
                </div>
              </div>
              <div className="property-grid">
                {d.properties
                  .filter((p) => !p.deleted_at)
                  .map((p, i) => (
                    <article className="panel property-card" key={p.id}>
                      <div className={`property-banner art-${i % 3}`}>
                        <Building2 size={54} />
                        <span className="badge">{p.type}</span>
                      </div>
                      <div className="property-content">
                        <div className="entity-heading">
                          <h2>{p.name}</h2>
                        </div>
                        <p className="muted property-address">
                          {p.address} · {p.district}
                        </p>
                        <div className="property-actions">
                          <button className="link" onClick={() => openEditor('properties', p)}>
                            {tr('Edit property')}
                          </button>
                          <button
                            className="link"
                            onClick={() => {
                              open('Add numbered units');
                              setEditItem(p);
                            }}
                          >
                            Add numbered units
                          </button>
                          <button
                            className="link danger-text"
                            onClick={() => {
                              open('Delete property');
                              setEditItem(p);
                            }}
                          >
                            Delete property
                          </button>
                        </div>
                        {Boolean(p.archived) && (
                          <span className="badge warning">{tr('Archived')}</span>
                        )}
                        <div className="unit-list">
                          {d.units
                            .filter((u) => u.property_id === p.id)
                            .map((u) => {
                              const t = currentTenancies.find((t) => t.unit_id === u.id);
                              return (
                                <div key={u.id}>
                                  <span>
                                    <strong>Unit {u.number}</strong>
                                    <small>
                                      {tr(
                                        u.unit_type === 'commercial'
                                          ? 'Commercial house'
                                          : u.unit_type === 'house'
                                            ? 'Full family house'
                                            : u.unit_type === 'double'
                                              ? 'Double room'
                                              : 'Single room',
                                      )}
                                    </small>
                                    <small>{t ? tenantName(t.tenant_id) : 'Vacant'}</small>
                                  </span>
                                  <span>
                                    {money(u.rent)}
                                    <small>{tr('Reference rate')}</small>
                                  </span>
                                  <span className={`badge ${t ? 'success' : ''}`}>
                                    {u.unavailable ? 'Unavailable' : t ? 'Occupied' : 'Vacant'}
                                  </span>
                                  <button className="link" onClick={() => openEditor('units', u)}>
                                    Edit
                                  </button>
                                </div>
                              );
                            })}
                        </div>
                        <button className="link" onClick={() => open('Add unit')}>
                          <Plus size={15} />
                          Add rental unit
                        </button>
                      </div>
                    </article>
                  ))}
              </div>
              {!d.properties.filter((p) => !p.deleted_at).length && (
                <Empty
                  title="A home for your properties"
                  text="Start with the name and location of your first property."
                  action="Add property"
                  onClick={() => open('Add property')}
                />
              )}
            </>
          )}
          {page === 'Tenants' && (
            <>
              <div className="tenant-filters">
                <label className="search">
                  <Search size={17} />
                  <input
                    aria-label="Search tenants"
                    placeholder="Search tenants…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <label className="field" style={{ marginBottom: 0 }}>
                  Show tenants
                  <select
                    aria-label="Show tenants"
                    value={tenantFilter}
                    onChange={(e) => setTenantFilter(e.target.value)}
                  >
                    <option value="all">All tenants</option>
                    <option value="outstanding">With outstanding rent</option>
                    <option value="clear">No outstanding rent</option>
                  </select>
                </label>
                <label className="field" style={{ marginBottom: 0 }}>
                  Sort tenants
                  <select
                    aria-label="Sort tenants"
                    value={tenantSort}
                    onChange={(e) => setTenantSort(e.target.value)}
                  >
                    <option value="name">Name A–Z</option>
                    <option value="balance">Highest balance first</option>
                  </select>
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={showDeletedTenants}
                    onChange={(e) => setShowDeletedTenants(e.target.checked)}
                  />
                  Include deleted tenants
                </label>
              </div>
              <div className="section-toolbar tenant-list-toolbar">
                <p>{tr('Tenant records')}</p>
                <button className="secondary" onClick={() => open('Assign tenancy')}>
                  <Plus size={16} />
                  {tr('Assign tenancy')}
                </button>
              </div>
              <div className="tenant-grid">
                {d.tenants
                  .filter((t) => showDeletedTenants || t.lifecycle === 'active')
                  .filter(filter)
                  .filter(
                    (t) =>
                      tenantFilter === 'all' ||
                      (tenantFilter === 'outstanding'
                        ? t.outstanding_balance > 0
                        : !t.outstanding_balance),
                  )
                  .sort((a, b) =>
                    tenantSort === 'balance'
                      ? (b.outstanding_balance || 0) - (a.outstanding_balance || 0) ||
                        a.name.localeCompare(b.name)
                      : a.name.localeCompare(b.name),
                  )
                  .map((t) => {
                    const tenancies = d.tenancies.filter((n) => n.tenant_id === t.id);
                    const balance = d.charges
                      .filter((c) => tenancies.some((n) => n.id === c.tenancy_id))
                      .reduce((s, c) => s + c.balance, 0);
                    return (
                      <article className="panel tenant-card" key={t.id}>
                        <div className="tenant-card-heading">
                          <span className="avatar">{t.name[0]}</span>
                          <div>
                            <h2>{t.name}</h2>
                            <p className="muted">{t.phone}</p>
                          </div>
                        </div>
                        <TenantDocuments
                          tenant={t}
                          request={api}
                          available={Boolean(config?.storage_available)}
                          canUpload={t.lifecycle === 'active'}
                        />
                        <div className="tenant-balance">
                          <small>
                            {tr(balance > 0 ? 'Unpaid rent balance' : 'No outstanding rent')}
                          </small>
                          <strong>{money(balance)}</strong>
                        </div>
                        {tenancies.map((n) => (
                          <div className="tenancy-line" key={n.id}>
                            {propertyName(d.units.find((u) => u.id === n.unit_id)?.property_id)} ·
                            Unit {d.units.find((u) => u.id === n.unit_id)?.number} ·{' '}
                            {displayDate(n.start_date)}
                            {n.end_date && ` to ${displayDate(n.end_date)}`}
                            <br />
                            {(!n.end_date || n.end_date > d.today) && (
                              <button
                                className="link"
                                onClick={() => void act(() => startCashRecord(n.id))}
                              >
                                Record new rent
                              </button>
                            )}
                            <br />
                            {money(n.current_rent ?? n.rent)} /{' '}
                            {
                              ({ 1: 'month', 3: 'quarter', 6: 'half-year', 12: 'year' } as Row)[
                                n.frequency
                              ]
                            }
                            {(!n.end_date || n.end_date > d.today) && (
                              <div className="entity-actions">
                                <button className="link" onClick={() => openTenancy('end', n)}>
                                  Move out / end rental
                                </button>
                                <button className="link" onClick={() => openTenancy('rate', n)}>
                                  {tr('Change rent')}
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                        <p className="small muted">
                          Emergency: {t.emergency_name || 'Not added'} {t.emergency_phone}
                        </p>
                        <div className="entity-actions">
                          <TenantDeletion tenant={t} request={api} refresh={refresh} />
                          {t.lifecycle !== 'personal_details_removed' &&
                            (d.subscription.tenant_portal ? (
                              <LandlordTenantAccess tenant={t} request={api} />
                            ) : (
                              <p className="muted">
                                Tenant portal is included with Plus, Pro and Lifetime.{' '}
                                <button className="link" onClick={() => setPage('Plans & Billing')}>
                                  Explore plans
                                </button>
                              </p>
                            ))}
                          {t.lifecycle === 'active' && (
                            <button className="link" onClick={() => openEditor('tenants', t)}>
                              {tr('Edit tenant')}
                            </button>
                          )}
                          <button
                            className="link"
                            onClick={() => {
                              setReportTenant(t.id);
                              setPage('Reports');
                            }}
                          >
                            View statement
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
              {d.tenants.length > 0 &&
                !d.tenants
                  .filter((t) => showDeletedTenants || t.lifecycle === 'active')
                  .filter(filter)
                  .some(
                    (t) =>
                      tenantFilter === 'all' ||
                      (tenantFilter === 'outstanding'
                        ? t.outstanding_balance > 0
                        : !t.outstanding_balance),
                  ) && (
                  <Empty
                    title="No tenants match this filter"
                    text="Change the balance filter or search to see other tenants."
                    action="Show all tenants"
                    onClick={() => {
                      setShowDeletedTenants(true);
                      setTenantFilter('all');
                      setQuery('');
                    }}
                  />
                )}
              {!d.tenants.length && (
                <Empty
                  title="Meet your tenants"
                  text="Keep tenant contacts, rental assignments, rent history and optional private documents together."
                  action="Add tenant"
                  onClick={() => open('Add tenant')}
                />
              )}
            </>
          )}
          {page === 'Rent records' && (
            <>
              {metrics}
              <div className="section-toolbar">
                <h2>Cash rent received</h2>
                <button
                  className="secondary"
                  onClick={() => {
                    setPage('Tenants');
                    setTenantFilter('outstanding');
                    setTenantSort('balance');
                    setShowDeletedTenants(true);
                  }}
                >
                  View tenants with unpaid rent
                </button>
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <p className="muted">
                    These are records of cash already received. Coverage dates are calculated from
                    the room rate; unpaid balances are listed under Tenants.
                  </p>
                </div>
                {paymentRows(d.payments)}
              </section>
            </>
          )}
          {page === 'Receipts' && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>{tr('Receipt history')}</h2>
                  <p>{tr('Reprint an existing receipt without recording another payment.')}</p>
                </div>
              </div>
              {paymentRows(d.payments)}
            </section>
          )}
          {page === 'Reports' && (
            <Reports
              portfolio={d}
              request={api}
              initialTenant={reportTenant}
              onTenantClear={() => setReportTenant('')}
            />
          )}
          {page === 'Notifications' && (
            <section className="panel report-panel">
              <div className="panel-heading">
                <div>
                  <h2>{tr('Rent reminders')}</h2>
                  <p>
                    WhatsApp messages are shared manually. Automatic and custom SMS settings are in
                    Plans & Billing → SMS credits.
                  </p>
                </div>
                <span className="badge">{tr('Manual sharing')}</span>
              </div>
              {overdue.map((c) => {
                const t = d.tenancies.find((t) => t.id === c.tenancy_id)!;
                const tenant = d.tenants.find((n) => n.id === t.tenant_id)!;
                const message = `Hello ${tenant.name}, a friendly reminder that ${money(c.balance)} rent for the period starting ${c.period_start} is outstanding. Please contact ${user.name} on ${user.phone}. Thank you.`;
                return (
                  <div className="reminder" key={c.id}>
                    <span className="metric-icon amber">
                      <Bell size={18} />
                    </span>
                    <div>
                      <strong>{tenant.name}</strong>
                      <p>
                        {money(c.balance)} · due {c.due_date}
                      </p>
                    </div>
                    <a
                      className="secondary"
                      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Prepare WhatsApp <ArrowRight size={15} />
                    </a>
                  </div>
                );
              })}
              {!overdue.length && (
                <p className="muted">{tr('No overdue rent reminders to prepare.')}</p>
              )}
              <h3>{tr('Upcoming rent periods')}</h3>
              {nextDue.slice(0, 20).map((t) => (
                <div className="reminder" key={t.id}>
                  <span>{tenancyLabel(t)}</span>
                  <strong>{displayDate(t.due)}</strong>
                </div>
              ))}
              <p className="small muted">
                Reminders are prepared for you to send. Choose the tenant’s WhatsApp chat, review
                the message and send it yourself.
              </p>
            </section>
          )}
          {page === 'Settings' && (
            <>
              <Preferences />
              <OfflineHub user={user} subscription={d.subscription} onSynced={refresh} />
              <AccountSettings
                user={user}
                request={api}
                onUpdated={(u: Row) => {
                  setUser({ ...user, ...u });
                  setNotice('Profile updated.');
                }}
                onSignedOut={() => {
                  setUser(null);
                  setData(null);
                  setNotice('Password updated. Sign in with your new password.');
                }}
              />
            </>
          )}
          {page === 'Plans & Billing' && <PlansBilling onUpdated={refresh} tenants={d.tenants} />}
          {page === 'Overview' && !modal && <SponsorPlacement subscription={d.subscription} />}
          <footer className="main-footer">
            <span>
              Nyumba <span>{tr('Your Properties. Your Peace of Mind.')}</span>
            </span>
          </footer>
        </main>
      </div>
      {modal && (
        <div className="modal-backdrop">
          <section
            className={`modal ${modal === 'Receipt' ? 'receipt-modal' : ''}`}
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={modal}
            tabIndex={-1}
          >
            <div className="modal-header">
              <h2>{tr(modal)}</h2>
              <button className="icon-button" aria-label="Close dialog" onClick={close}>
                <X size={20} />
              </button>
            </div>
            {error && (
              <div className="error" role="alert">
                {tr(error)}
              </div>
            )}
            {modal === 'Pending rent record' && pendingDraft && (
              <div>
                <p>
                  A rent record is already in progress for{' '}
                  <strong>{pendingDraft.rental?.tenant_name}</strong>. Check it before beginning
                  another record so the same received rent is not entered twice.
                </p>
                <div className="info">
                  <FileText size={18} />
                  {pendingDraft.submitted
                    ? 'A save may already have reached the server. Resume will look up the original request and show its receipt or let you retry the identical record.'
                    : 'This draft has not been submitted. Resume it, or discard it before starting a different record.'}
                </div>
                <div className="form-actions">
                  <button className="primary" disabled={busy} onClick={resumeDraft}>
                    {busy ? 'Checking…' : 'Check / resume record'}
                  </button>
                  {!pendingDraft.submitted && (
                    <button
                      className="secondary"
                      onClick={() => {
                        clearDraft();
                        close();
                        setModal('Record rent received');
                      }}
                    >
                      Discard unsaved draft
                    </button>
                  )}
                </div>
              </div>
            )}
            {modal.startsWith('Edit ') && editItem && (
              <EntityEditor
                kind={editKind}
                item={editItem}
                properties={d.properties}
                request={api}
                onSaved={saved}
                busy={busy}
                setBusy={setBusy}
                onError={setError}
              />
            )}
            {(modal === 'Move out tenant' || modal === 'Change rent') && editItem && (
              <TenancyAction
                mode={modal === 'Move out tenant' ? 'end' : 'rate'}
                item={editItem}
                today={d.today}
                request={api}
                onSaved={saved}
                busy={busy}
                setBusy={setBusy}
                onError={setError}
              />
            )}
            {modal === 'Delete property' && editItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const password = new FormData(e.currentTarget).get('password');
                  void act(async () => {
                    await api('properties/' + editItem.id, { password }, 'DELETE');
                    await saved();
                  });
                }}
              >
                <p>
                  Delete <strong>{editItem.name}</strong> from your property list? Rent history and
                  receipts will be preserved. Current and future tenants must be moved out first.
                </p>
                <Field
                  label="Confirm your password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                />
                <Submit busy={busy} label="Delete property" />
              </form>
            )}
            {modal === 'Add numbered units' && editItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const body = Object.fromEntries(new FormData(e.currentTarget));
                  void act(async () => {
                    await api('properties/' + editItem.id + '/units/batch', body);
                    await saved();
                  });
                }}
              >
                <p>Add a numbered range to {editItem.name}. Existing units are kept.</p>
                <Field
                  label="Number of units"
                  name="unit_count"
                  type="number"
                  min="1"
                  max="1000"
                  defaultValue="1"
                />
                <Field label="First unit reference" name="unit_from" defaultValue="S001" />
                <Field label="Last unit reference" name="unit_to" defaultValue="S001" />
                <Select label="Unit type" name="unit_type">
                  <option value="single">Single room</option>
                  <option value="double">Double room</option>
                  <option value="house">Full family house</option>
                  <option value="commercial">Commercial house</option>
                </Select>
                <Field
                  label="Monthly rent per unit (UGX)"
                  name="rent"
                  type="number"
                  min="1"
                  required={false}
                />
                <p className="muted">
                  For 10 units use S001 to S010. Leave rent blank to use the property's rate for the
                  selected unit type.
                </p>
                <Submit busy={busy} label="Add numbered units" />
              </form>
            )}
            {modal === 'Add property' && (
              <form onSubmit={create('properties')}>
                <Field label="Property name" name="name" placeholder="e.g. Mukasa Court" />
                <div className="form-grid">
                  <Field label="District" name="district" placeholder="e.g. Wakiso" />
                  <Select label="Property type" name="type">
                    <option value="Residential">{tr('Residential')}</option>
                    <option value="Family house">Full family house</option>
                    <option value="Commercial">{tr('Commercial')}</option>
                    <option value="Mixed use">{tr('Mixed use')}</option>
                  </Select>
                </div>
                <Field label="Physical address / area" name="address" />
                <div className="form-grid">
                  <Field
                    label="Number of units"
                    name="unit_count"
                    type="number"
                    min="1"
                    max="1000"
                    defaultValue="1"
                  />
                  <Field
                    label="First unit reference"
                    name="unit_from"
                    defaultValue="001"
                    placeholder="S001"
                    maxLength={28}
                  />
                  <Field
                    label="Last unit reference"
                    name="unit_to"
                    defaultValue="001"
                    placeholder="S010"
                    maxLength={28}
                  />
                  <p className="muted">
                    For 10 units, enter S001 to S010. The prefix and leading zeros are preserved.
                  </p>
                  <Field
                    label="Commercial house monthly rent (UGX)"
                    name="commercial_rent"
                    required={false}
                    type="number"
                    min="1"
                    step="1"
                  />
                  <Field
                    label="Single room monthly rent (UGX)"
                    name="single_rent"
                    required={false}
                    type="number"
                    min="1"
                    step="1"
                  />
                  <Field
                    label="Full family house monthly rent (UGX)"
                    name="house_rent"
                    type="number"
                    min="1"
                    step="1"
                    required={false}
                  />
                  <Field
                    label="Double room monthly rent (UGX)"
                    name="double_rent"
                    type="number"
                    min="1"
                    step="1"
                    required={false}
                  />
                </div>
                <p className="small muted">
                  Units are created in order, for example 001, 002, 003. Set each double room’s type
                  after creating the property.
                </p>
                <Submit busy={busy} label="Save property" />
              </form>
            )}
            {modal === 'Add unit' && (
              <form
                onSubmit={create('units')}
                onChange={(e) => {
                  const changed = e.target as unknown as HTMLInputElement;
                  if (!['unit_type', 'property_id'].includes(changed.name)) return;
                  const form = e.currentTarget;
                  const property = d.properties.find(
                    (p) =>
                      p.id === (form.elements.namedItem('property_id') as HTMLSelectElement).value,
                  );
                  const kind = (form.elements.namedItem('unit_type') as HTMLSelectElement).value;
                  const rate =
                    property?.[
                      kind === 'commercial'
                        ? 'commercial_rent'
                        : kind === 'house'
                          ? 'house_rent'
                          : kind === 'double'
                            ? 'double_rent'
                            : 'single_rent'
                    ];
                  (form.elements.namedItem('rent') as HTMLInputElement).value = rate
                    ? String(rate)
                    : '';
                }}
              >
                <Select label="Property" name="property_id">
                  <option value="">{tr('Select property')}</option>
                  {d.properties
                    .filter((p) => !p.deleted_at)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </Select>
                <Field label="Unit / room number" name="number" />
                <Select label="Room type" name="unit_type">
                  <option value="single">{tr('Single room')}</option>
                  <option value="double">{tr('Double room')}</option>
                  <option value="house">Full family house</option>
                  <option value="commercial">Commercial house</option>
                </Select>
                <Field
                  label="Reference rental rate (UGX)"
                  name="rent"
                  required={false}
                  type="number"
                  min="1"
                  max="1000000000000"
                  step="1"
                />
                <p className="small muted">
                  The tenancy sets the actual amount and billing frequency.
                </p>
                <Submit busy={busy} label="Save unit" />
              </form>
            )}
            {modal === 'Add tenant' && (
              <form onSubmit={create('tenants')}>
                <Field label="Full legal name" name="name" />
                <Field label="Telephone" name="phone" type="tel" />
                <Select label="Room / unit" name="unit_id">
                  <option value="">Choose an available room</option>
                  {d.units
                    .filter(
                      (u) =>
                        !u.unavailable &&
                        !u.archived &&
                        !d.properties.find((p) => p.id === u.property_id)?.archived &&
                        !d.tenancies.some(
                          (n) => n.unit_id === u.id && (!n.end_date || n.end_date > d.today),
                        ),
                    )
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {propertyName(u.property_id)} · {u.number} · {money(u.rent)}/month
                      </option>
                    ))}
                </Select>
                <Field
                  label="Move-in date (you can choose a past date)"
                  name="start_date"
                  type="date"
                  defaultValue={d.today}
                  max={d.today}
                />
                <p className="small muted">
                  Use the date the tenant actually moved in. You can select a past date when
                  entering an existing tenant or transferring records from a receipt book. Nyumba
                  will use that date as the tenancy and billing start date.
                </p>
                <p className="small muted">
                  The room's price is used automatically. After saving, record the cash already
                  received for this tenant.
                </p>
                <div className="form-grid">
                  <Field label="Emergency contact name" name="emergency_name" required={false} />
                  <Field
                    label="Emergency telephone"
                    name="emergency_phone"
                    type="tel"
                    required={false}
                  />
                </div>
                <Field label="Notes (optional)" name="notes" required={false} maxLength={1000} />
                <div className="info">
                  <ShieldCheck size={18} />
                  Save the tenant first, then open their private documents to add identification
                  securely.
                </div>
                <Submit busy={busy} label="Save tenant and record cash rent" />
              </form>
            )}
            {modal === 'Assign tenancy' && (
              <form onSubmit={create('tenancies')}>
                <Select label="Tenant" name="tenant_id">
                  <option value="">{tr('Select tenant')}</option>
                  {d.tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
                <div className="field">
                  {tr('Rental unit(s)')}
                  <div className="multi-select-list">
                    {d.units
                      .filter(
                        (u) =>
                          !u.unavailable &&
                          !u.archived &&
                          !d.properties.find((p) => p.id === u.property_id)?.archived &&
                          !d.tenancies.some(
                            (n) =>
                              n.unit_id === u.id &&
                              (!n.end_date || n.end_date > d.today) &&
                              d.tenants.some((t) => t.id === n.tenant_id),
                          ),
                      )
                      .map((u) => (
                        <label className="check-field" key={u.id}>
                          <input type="checkbox" name="unit_ids" value={u.id} />
                          {propertyName(u.property_id)} · Unit {u.number} · {money(u.rent)}/month
                        </label>
                      ))}
                  </div>
                  <p className="small muted">
                    Select one or more units when the same tenant occupies multiple units. Each unit
                    keeps its own rental rate.
                  </p>
                </div>
                <div className="form-grid">
                  <Field
                    label="Move-in date"
                    name="start_date"
                    type="date"
                    defaultValue={d.today}
                  />
                  <Field
                    label="Billing start date"
                    name="billing_start"
                    type="date"
                    defaultValue={d.today}
                  />
                </div>
                <div className="form-grid">
                  <Select label="Rent frequency" name="frequency">
                    <option value="1">{tr('Monthly')}</option>
                  </Select>
                  <Field
                    label="Rent per full period (UGX)"
                    name="rent"
                    type="number"
                    min="1"
                    step="1"
                    max="1000000000000"
                  />
                </div>
                <Field
                  label="End date (optional, exclusive)"
                  name="end_date"
                  type="date"
                  required={false}
                />
                <p className="small muted">
                  Full rent is billed at each calendar period start. Mid-period proration and
                  deposits are not included.
                </p>
                <Submit busy={busy} label="Create tenancy" />
              </form>
            )}
            {modal === 'Record rent received' && !preview && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!selectedRental) {
                    setError('Find and select a registered tenant and room before recording rent.');
                    return;
                  }
                  const body = formBody(e.currentTarget);
                  body.tenant_id = selectedRental.tenant_id;
                  body.tenancy_id = selectedRental.id;
                  body.amount = Number(body.amount);
                  body.auto_period = autoPeriod;
                  if (autoPeriod) {
                    delete body.period_start;
                    delete body.period_end;
                  }
                  body.request_key = payment?.request_key || crypto.randomUUID();
                  void act(async () => {
                    const draft = {
                      body,
                      rental: selectedRental,
                      submitted: Boolean(pendingDraft?.submitted),
                    };
                    rememberDraft(draft);
                    setPayment(body);
                    setPreview(await api('payments/preview', body));
                  });
                }}
              >
                <Field
                  label="Tenant name"
                  name="tenant_search"
                  placeholder="Type the tenant’s name…"
                  autoComplete="off"
                  value={tenantSearch}
                  onChange={(e: any) => {
                    setTenantSearch(e.target.value);
                    setSelectedRental(null);
                    setTenantMatches([]);
                    setPeriodStart('');
                    setPeriodEnd('');
                  }}
                />
                {!selectedRental && (
                  <div className="tenant-lookup" aria-live="polite">
                    {tenantSearch.trim().length < 2 && (
                      <p className="small muted">
                        Enter at least two letters to find a registered tenant.
                      </p>
                    )}
                    {searching && <p className="small muted">Looking up tenant records…</p>}
                    {searchError && (
                      <p className="error" role="alert">
                        {searchError}
                      </p>
                    )}
                    {!searching &&
                      !searchError &&
                      tenantSearch.trim().length >= 2 &&
                      !tenantMatches.length && (
                        <div className="info">
                          No matching tenant found. Register the tenant and assign their room first.
                        </div>
                      )}
                    {tenantMatches.map((tenant) => (
                      <div key={tenant.id} className="tenant-match">
                        {tenant.rentals.length ? (
                          tenant.rentals.map((r: Row) => (
                            <button
                              type="button"
                              className="tenant-match-button"
                              key={r.id}
                              onClick={() => {
                                void (async () => {
                                  try {
                                    setSearching(true);
                                    setError('');
                                    const context = await api('tenancies/' + r.id + '/rent-context');
                                    setSelectedRental(context);
                                    setTenantSearch(tenant.name);
                                    setTenantMatches([]);
                                    // Let the landlord choose the billing period before previewing the receipt.
                                    setAutoPeriod(false);
                                    setPeriodStart(
                                      context.previous_period_end ||
                                        context.suggested_period_start ||
                                        '',
                                    );
                                    setPeriodEnd(context.suggested_period_end || '');
                                  } catch (e: any) {
                                    setSearchError(e.message);
                                  } finally {
                                    setSearching(false);
                                  }
                                })();
                              }}
                            >
                              <span>
                                <strong>{tenant.name}</strong>
                                <small>
                                  {r.property} · Room / unit {r.unit}
                                </small>
                                <small>
                                  {tenant.phone}
                                  {r.end_date && r.end_date <= d.today ? ' · Previous rental' : ''}
                                </small>
                              </span>
                              <ChevronRight size={17} />
                            </button>
                          ))
                        ) : (
                          <div className="info">
                            <span>
                              <strong>{tenant.name}</strong>
                              <br />
                              This tenant has no room assigned yet. Assign their room before
                              recording rent.
                            </span>
                            <button
                              type="button"
                              className="link"
                              onClick={() => open('Assign tenancy')}
                            >
                              Assign room
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setPage('Tenants');
                        open('Add tenant');
                      }}
                    >
                      <Plus size={15} />
                      Register a new tenant
                    </button>
                  </div>
                )}
                {selectedRental && (
                  <div className="selected-rental">
                    <Check size={18} />
                    <div>
                      <strong>{selectedRental.tenant_name}</strong>
                      <p>
                        {selectedRental.property} · Room / unit {selectedRental.unit}
                      </p>
                      <small>
                        {selectedRental.phone} · Rent {money(selectedRental.rent)} per{' '}
                        {
                          ({ 1: 'month', 3: 'quarter', 6: 'half-year', 12: 'year' } as Row)[
                            selectedRental.frequency
                          ]
                        }
                      </small>
                    </div>
                  </div>
                )}
                {selectedRental?.previous_period_end &&
                  d.charges.some((c) => c.tenancy_id === selectedRental.id && c.balance > 0) && (
                    <details className="unpaid-periods">
                      <summary>Record cash against an earlier balance</summary>
                      <h3>{tr('Earlier or unpaid rent periods')}</h3>
                      <p className="small muted">
                        Choose a period below when recording a top-up for its outstanding balance.
                      </p>
                      {d.charges
                        .filter((c) => c.tenancy_id === selectedRental.id && c.balance > 0)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="period-choice"
                            onClick={() => {
                              if (c.opening_balance) {
                                close();
                                setPage('Opening balances / import');
                                return;
                              }
                              setRentEdit(true);
                              setAutoPeriod(false);
                              setPeriodStart(c.period_start);
                              setPeriodEnd(c.period_end);
                            }}
                          >
                            <span>
                              {c.opening_balance
                                ? 'Opening arrears brought into Nyumba'
                                : `${c.period_start} → ${c.period_end}`}
                            </span>
                            <strong>{money(c.balance)} remaining</strong>
                          </button>
                        ))}
                    </details>
                  )}
                <fieldset className="rent-entry-fields" disabled={!selectedRental}>
                  {selectedRental && (
                    <p className="small muted">
                      {selectedRental.previous_period_end
                        ? `New coverage starts on ${selectedRental.previous_period_end}, when the previous period ends.`
                        : 'This is the first rent record for this room. The period starts on the payment date.'}{' '}
                      Enter the amount received. Nyumba calculates the end date from the rent rate.
                    </p>
                  )}
                  <div className={rentEdit ? 'form-grid' : ''}>
                    <Field
                      label="Cash already received (UGX)"
                      name="amount"
                      type="number"
                      min="1"
                      step="1"
                      max="1000000000000"
                      defaultValue={payment?.amount || ''}
                    />
                    <div hidden={!rentEdit}>
                      <Field
                        label="Date cash was received"
                        name="payment_date"
                        type="date"
                        defaultValue={payment?.payment_date || d.today}
                        max={d.today}
                      />
                    </div>
                  </div>
                  <div className="info">
                    <CalendarDays size={18} />
                    Choose the billing period this payment covers. These dates are available before
                    you preview the receipt, which is important when entering rent from an older
                    receipt book.
                  </div>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={autoPeriod}
                      disabled={Number(selectedRental?.frequency) !== 1}
                      onChange={(e) => setAutoPeriod(e.target.checked)}
                    />
                    {tr('Calculate months and end date automatically')}
                  </label>
                  {Number(selectedRental?.frequency) !== 1 && (
                    <p className="small muted">
                      Automatic month calculation requires monthly rent. Choose the dates for this
                      existing rental.
                    </p>
                  )}
                  {!autoPeriod && (
                    <div className="form-grid">
                      <Field
                        label="Billing period — from"
                        name="period_start"
                        type="date"
                        value={periodStart}
                        onChange={(e: any) => setPeriodStart(e.target.value)}
                      />
                      <Field
                        label="Billing period — to"
                        name="period_end"
                        type="date"
                        value={periodEnd}
                        onChange={(e: any) => setPeriodEnd(e.target.value)}
                      />
                    </div>
                  )}
                  <button type="button" className="link" onClick={() => setRentEdit(!rentEdit)}>
                    {rentEdit ? 'Hide payment date and notes' : 'Edit payment date and notes'}
                  </button>
                  <div hidden={!rentEdit}>
                    <Field
                      label="Notes (optional)"
                      name="notes"
                      required={false}
                      maxLength={1000}
                      defaultValue={payment?.notes || ''}
                    />
                  </div>
                  <div className="info">
                    <FileText size={18} />
                    Record cash already received outside Nyumba. The payment date is the actual date
                    you received it.
                  </div>
                  <Submit busy={busy} disabled={!selectedRental} label="Preview rent record" />
                </fieldset>
              </form>
            )}
            {modal === 'Record rent received' && preview && payment && (
              <div>
                <div className="payment-total">
                  <span>{tr('Cash received')}</span>
                  <strong>{money(payment.amount)}</strong>
                </div>
                <h3>{tr('Review the rent received')}</h3>
                {preview.months_covered != null && (
                  <p>
                    {tr('Months covered')}: <strong>{preview.months_covered}</strong> ·{' '}
                    {preview.rate_schedule ? (
                      'Scheduled rent rates apply'
                    ) : (
                      <>
                        {tr('Monthly rent')}: {money(preview.monthly_rate)}
                      </>
                    )}
                  </p>
                )}
                {preview.rate_schedule && (
                  <ul>
                    {preview.rate_schedule.map((r: Row) => (
                      <li key={r.period_start}>
                        {r.period_start} to {r.period_end}: {money(r.monthly_rate)} per month
                      </li>
                    ))}
                  </ul>
                )}
                <p className="small">
                  Period paid for: {preview.period_start} to {preview.period_end}. The period ends
                  on {preview.period_end}.
                </p>
                {preview.allocations.map((a: Row) => (
                  <div className="allocation" key={a.charge_id}>
                    <span>
                      {a.period_start} → {a.period_end}
                    </span>
                    <strong>{money(a.amount)}</strong>
                  </div>
                ))}
                <div className="allocation">
                  <span>{tr('Advance credit')}</span>
                  <strong>{money(preview.credit)}</strong>
                </div>
                <div className="allocation">
                  <span>{tr('Balance for the selected period')}</span>
                  <strong>{preview.remaining === 0 ? 'Nil' : money(preview.remaining)}</strong>
                </div>
                {preview.portfolio_remaining !== undefined && (
                  <div className="allocation">
                    <span>{tr('Total unpaid rent for this rental')}</span>
                    <strong>{money(preview.portfolio_remaining)}</strong>
                  </div>
                )}
                <p className="small muted">
                  Check the amount, rental period and balance before saving.
                </p>
                <div className="form-actions">
                  {!pendingDraft?.submitted && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        setPreview(null);
                      }}
                    >
                      {tr('Edit details')}
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        rememberDraft({ body: payment, rental: selectedRental, submitted: true });
                        const r = await api('payments', payment);
                        setReceipt(r);
                        setModal('Receipt');
                        setPreview(null);
                        setPayment(null);
                        clearDraft();
                        await refresh().catch(() =>
                          setNotice(
                            'Rent record saved and receipt issued. Properties refresh failed; retry from the overview.',
                          ),
                        );
                      })
                    }
                  >
                    {busy ? 'Saving…' : 'Save rent record'}
                    <Check size={16} />
                  </button>
                </div>
              </div>
            )}
            {modal === 'Receipt' && receipt && (
              <>
                <div className="receipt-tools">
                  <Select
                    label="Paper size"
                    name="paper"
                    value={paper}
                    onChange={(e: any) => setPaper(e.target.value)}
                  >
                    <option>A4</option>
                    <option>58mm</option>
                    <option>80mm</option>
                  </Select>
                  <a
                    className="secondary"
                    href={`/api/receipts/${receipt.id}/pdf?paper=${encodeURIComponent(paper)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download size={16} />
                    {tr('Download PDF')}
                  </a>
                  <button className="secondary" onClick={() => window.print()}>
                    <Printer size={16} />
                    {tr('Print / Save PDF')}
                  </button>
                </div>
                <div className={`receipt paper-${paper}`} id="print-receipt" lang="en">
                  <div className="receipt-brand">
                    <strong>{receipt.estate_name || receipt.landlord}</strong>
                  </div>
                  <h2>
                    {receipt.opening_balance_settlement
                      ? 'OPENING ARREARS RECEIPT'
                      : 'CASH RENT RECEIPT'}
                  </h2>
                  {receipt.correction && (
                    <p className="notice">
                      CORRECTED ORIGINAL: {receipt.correction.reason}
                      <br />
                      <button
                        className="link"
                        onClick={() => showReceipt(receipt.correction.replacement_receipt_id)}
                      >
                        Open replacement receipt
                      </button>
                    </p>
                  )}
                  {receipt.reversal && (
                    <p className="notice">HISTORICAL RECORD: {receipt.reversal.reason}</p>
                  )}
                  <p className="small">
                    {receipt.landlord} · {receipt.landlord_phone}
                  </p>
                  <dl>
                    <dt>Receipt No.</dt>
                    <dd>{receipt.number}</dd>
                    <dt>Cash received from</dt>
                    <dd>{receipt.tenant_name}</dd>
                    <dt>Property / rental unit</dt>
                    <dd>
                      {receipt.property} / {receipt.unit}
                    </dd>
                    <dt>Amount received</dt>
                    <dd>
                      <strong>{money(receipt.amount)}</strong>
                    </dd>
                    <dt>Amount in words</dt>
                    <dd>{receipt.amount_words}</dd>
                    <dt>Payment date</dt>
                    <dd>{receipt.payment_date}</dd>
                    <dt>
                      {receipt.opening_balance_settlement
                        ? 'Historical opening period'
                        : 'Rental period'}
                    </dt>
                    <dd>
                      {receipt.period_start || receipt.allocations?.[0]?.period_start} to{' '}
                      {receipt.period_end || receipt.allocations?.at(-1)?.period_end}
                    </dd>
                    <dt>
                      {receipt.opening_balance_settlement
                        ? 'Tracking starts (no coverage extension)'
                        : 'Coverage end date'}
                    </dt>
                    <dd>{receipt.period_end || receipt.allocations?.at(-1)?.period_end}</dd>
                    <dt>Balance for this period</dt>
                    <dd>{receipt.remaining === 0 ? 'Nil' : money(receipt.remaining)}</dd>
                    {receipt.credit > 0 && (
                      <>
                        <dt>Advance rent credit</dt>
                        <dd>{money(receipt.credit)}</dd>
                      </>
                    )}
                  </dl>
                  {receipt.rate_schedule && (
                    <div className="receipt-rate-schedule">
                      <strong>Applicable monthly rent</strong>
                      {receipt.rate_schedule.map((r: Row) => (
                        <p key={r.period_start}>
                          {r.period_start} to {r.period_end}: {money(r.monthly_rate)} per month
                        </p>
                      ))}
                    </div>
                  )}
                  {receipt.notes && <p>Notes: {receipt.notes}</p>}
                  {receipt.tenant_access && (
                    <div className="receipt-tenant-access">
                      <strong>Private tenant access</strong>
                      <p>Account reference: {receipt.tenant_access.account_ref}</p>
                      {receipt.tenant_access.code ? (
                        <>
                          <p>
                            One-use setup code:{' '}
                            <strong className="tenant-code">{receipt.tenant_access.code}</strong>
                          </p>
                          <p>
                            Open Nyumba
                            {receipt.tenant_access.url ? (
                              <> or visit {receipt.tenant_access.url}</>
                            ) : (
                              ''
                            )}
                            , choose Tenant and create your password using this code. Keep it
                            private. Expires {receipt.tenant_access.expires_at.slice(0, 10)}.
                          </p>
                        </>
                      ) : (
                        <p>
                          {receipt.tenant_access.activated
                            ? 'Account activated. Use your account reference and password.'
                            : 'Ask your landlord for a new setup code.'}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="signature">
                    <div>Landlord’s signature</div>
                    <span>Signing date: ___________________</span>
                  </div>
                  <p className="receipt-thanks">Thank you. Keep this receipt for your records.</p>
                </div>
                <div className="receipt-bottom">
                  <ReceiptDelivery key={receipt.id} receipt={receipt} />
                  {!receipt.reversal && !receipt.correction && (
                    <button
                      className="link"
                      onClick={() => {
                        open('Correct record');
                        setEditItem({ request_key: crypto.randomUUID() });
                      }}
                    >
                      Correct record
                    </button>
                  )}
                </div>
                <p className="small muted">
                  Receipts are always generated in English. Device sharing lets you choose the
                  recipient in WhatsApp.
                </p>
              </>
            )}
            {modal === 'Correct record' && receipt && editItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const body = formBody(e.currentTarget);
                  body.amount = Number(body.amount);
                  body.request_key = editItem.request_key;
                  void act(async () => {
                    const replacement = await api(`payments/${receipt.payment_id}/correct`, body);
                    setReceipt(replacement);
                    setModal('Receipt');
                    setEditItem(null);
                    await refresh().catch(() =>
                      setNotice(
                        'Correction saved. Refresh the properties when the connection is available.',
                      ),
                    );
                  });
                }}
              >
                <div className="info">
                  <FileText size={18} />
                  Correct a manual entry. The original receipt stays in history and is marked as
                  replaced; no money is transferred or reversed.
                </div>
                <Field
                  label="Correct amount received (UGX)"
                  name="amount"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={receipt.amount}
                />
                <Field
                  label="Actual payment date"
                  name="payment_date"
                  type="date"
                  max={d.today}
                  defaultValue={receipt.payment_date}
                />
                <div className="form-grid">
                  <Field
                    label="Period paid for — from"
                    name="period_start"
                    type="date"
                    defaultValue={receipt.period_start}
                  />
                  <Field
                    label="Period ends on"
                    name="period_end"
                    type="date"
                    defaultValue={receipt.period_end}
                  />
                </div>
                <Field label="Notes" name="notes" required={false} defaultValue={receipt.notes} />
                <Field label="Reason for correction" name="reason" maxLength={1000} />
                <Submit busy={busy} label="Save corrected record" />
              </form>
            )}
            {modal === 'About Nyumba' && (
              <div>
                <p>
                  Nyumba helps landlords manage properties, rental units, tenants and rent records
                  in one place. Record cash already received, track rent periods and balances, and
                  issue professional receipts.
                </p>
                <p>
                  Tenants can securely view their own rent history and receipts. Landlords can
                  manage deposits, import existing records and store identification documents
                  privately with the tenant’s permission.
                </p>
                <p>
                  Use Nyumba on the web or Android. Download, print or share receipt PDFs through
                  your device. Nyumba records money received outside the platform; it does not
                  collect or transfer money.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function Submit({
  busy,
  label,
  disabled = false,
}: {
  busy: boolean;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button className="primary wide" disabled={busy || disabled}>
      {busy ? 'Saving…' : label}
      <ArrowRight size={16} />
    </button>
  );
}
function Empty({ title, text, action, onClick }: any) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Home size={25} />
      </span>
      <h3>{tr(title)}</h3>
      <p>{text}</p>
      <button className="secondary" onClick={onClick}>
        <Plus size={16} />
        {tr(action)}
      </button>
    </div>
  );
}

void startMonitoring();
createRoot(document.getElementById('root')!, {
  onUncaughtError: reportRenderError,
  onCaughtError: reportRenderError,
}).render(
  shouldShowLanding(
    navigator.userAgent,
    window.location.search,
    !!document.querySelector('meta[name="nyumba-offline-shell"]'),
  ) ? (
    <LandingPage />
  ) : (
    <App />
  ),
);
