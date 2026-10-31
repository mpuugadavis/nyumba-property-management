import React, { useEffect, useState } from 'react';
import { View, ScrollView, Alert, RefreshControl } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { client, Row, money, configured, ApiError } from './src/api';
import { light, dark, words } from './src/theme';
import {
  Ui,
  Card,
  Txt,
  Btn,
  Field,
  Choices,
  Toggle,
  Sheet,
  Form,
  FormField,
  Loading,
} from './src/ui';
import Rent from './src/Rent';
import Receipt from './src/Receipt';
import Documents from './src/Documents';

function Login({ signed, notice }: { signed: (profile: Row) => Promise<void>; notice: string }) {
  const [mode, setMode] = useState('login'),
    [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [message, setMessage] = useState(notice),
    [busy, setBusy] = useState(false);
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 25, paddingTop: 50, paddingBottom: 50 }}
    >
      <Txt big style={{ fontSize: 42, fontWeight: '800' }}>
        Nyumba
      </Txt>
      <Txt muted>Your Properties. Your Peace of Mind.</Txt>
      <View style={{ height: 30 }} />
      <Card>
        <Txt big style={{ fontWeight: '700' }}>
          {mode === 'recovery'
            ? 'Reset your password'
            : mode === 'register'
              ? 'Create your landlord account'
              : 'Welcome home.'}
        </Txt>
        <Txt muted>
          {mode === 'recovery'
            ? 'We’ll email a secure reset link.'
            : 'Sign in to look after your properties and tenants.'}
        </Txt>
        {mode === 'register' && (
          <>
            <Field label="Your full name" value={name} onChange={setName} />
            <Field label="Telephone" value={phone} onChange={setPhone} />
          </>
        )}
        <Field label="Email address" value={email} onChange={setEmail} />
        {mode !== 'recovery' && (
          <Field label="Password" value={password} onChange={setPassword} secret />
        )}
        {mode === 'register' && <Txt muted>Use at least 12 characters for your password.</Txt>}
        <Btn
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            setMessage('');
            try {
              if (mode === 'recovery') {
                const result = await client.request('/api/recovery/request', { email });
                setMessage(result.message);
                return;
              }
              const result = await client.request('/api/mobile/' + mode, {
                email,
                password,
                ...(mode === 'register' ? { name, phone } : {}),
              });
              if (result.profile.verification_required) {
                setMessage(result.profile.message);
                setMode('login');
                setPassword('');
                return;
              }
              await client.setToken(result.token);
              setPassword('');
              await signed(result.profile);
            } catch (e: any) {
              setMessage(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy
            ? 'Connecting…'
            : mode === 'recovery'
              ? 'Send reset email'
              : mode === 'register'
                ? 'Create account'
                : 'Sign in'}
        </Btn>
        <Btn
          secondary
          disabled={busy}
          onPress={() => {
            setMode(mode === 'register' ? 'login' : 'register');
            setMessage('');
          }}
        >
          {mode === 'register' ? 'Already have an account? Sign in' : 'Create account'}
        </Btn>
        {mode !== 'recovery' ? (
          <Btn
            secondary
            disabled={busy}
            onPress={() => {
              setMode('recovery');
              setPassword('');
              setMessage('');
            }}
          >
            Forgot password?
          </Btn>
        ) : (
          <Btn secondary onPress={() => setMode('login')}>
            Back to sign in
          </Btn>
        )}
        {mode === 'login' && (
          <Btn
            secondary
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              setMessage('');
              try {
                const result = await client.request('/api/verification/request', { email });
                setMessage(result.message);
              } catch (e: any) {
                setMessage(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Resend verification email
          </Btn>
        )}
        {!!message && <Txt>{message}</Txt>}
      </Card>
      {!configured && (
        <Card>
          <Txt muted>
            This app is ready for the Nyumba online service to be connected. Its login screen is
            installed on your phone; no website setup is required from landlords.
          </Txt>
        </Card>
      )}
      <Txt muted>Nyumba records rent already received. It does not process payments.</Txt>
    </ScrollView>
  );
}
const tabs = [
  'Overview',
  'Properties',
  'Tenants',
  'Rent records',
  'Receipts',
  'Reports',
  'Settings',
];
const input = (key: string, label: string, type?: string, required = true): FormField => ({
  key,
  label,
  type,
  required,
});
const select = (key: string, label: string, options: Row[]): FormField => ({
  key,
  label,
  type: 'select',
  options: options as any,
});
export default function App() {
  const [user, setUser] = useState<Row | null>(null),
    [data, setData] = useState<Row | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState('Overview'),
    [notice, setNotice] = useState(''),
    [config, setConfig] = useState<Row>({}),
    [prefs, setPrefs] = useState({ dark: false, language: 'en' }),
    [sheet, setSheet] = useState<Row | null>(null),
    [query, setQuery] = useState(''),
    [report, setReport] = useState<Row | null>(null),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const p = prefs.dark ? dark : light,
    t = (s: string) => (prefs.language === 'lg' ? words[s] || s : s);
  const expire = async () => {
    await client.forgetToken();
    setUser(null);
    setData(null);
    setSheet(null);
    setNotice('Your session expired. Sign in again; a pending rent request can be resumed.');
  };
  const refresh = async () => {
    try {
      const next = await client.request('/api/portfolio');
      next.payments = next.payments.map((payment: Row) => {
        const rental = next.tenancies.find((n: Row) => n.id === payment.tenancy_id);
        const tenant = next.tenants.find((n: Row) => n.id === rental?.tenant_id);
        const unit = next.units.find((n: Row) => n.id === rental?.unit_id);
        return { ...payment, tenant_name: tenant?.name || 'Tenant', unit: unit?.number || '' };
      });
      setData(next);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await expire();
      throw e;
    }
  };
  const signed = async (profile: Row) => {
    setUser(profile);
    setNotice('');
    await refresh();
    setConfig(await client.request('/api/config'));
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice('');
    try {
      await fn();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) await expire();
      else setNotice(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    client.onUnauthorized = expire;
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync('nyumba.preferences');
        if (saved) setPrefs(JSON.parse(saved));
        const token = await SecureStore.getItemAsync('nyumba.session');
        if (token) {
          client.token = token;
          const profile = await client.request('/api/me');
          await signed(profile);
        }
      } catch (e: any) {
        if (e instanceof ApiError && e.status === 401) await client.forgetToken();
        else setNotice(e.message);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      client.onUnauthorized = undefined;
    };
  }, []);
  const savePrefs = async (next: typeof prefs) => {
    setPrefs(next);
    try {
      await SecureStore.setItemAsync('nyumba.preferences', JSON.stringify(next));
    } catch {
      setNotice('These settings could not be saved on this phone.');
    }
  };
  const saveForm = (
    title: string,
    path: string,
    fields: FormField[],
    initial: Row = {},
    method = 'POST',
    change?: any,
  ) => setSheet({ kind: 'form', title, path, fields, initial, method, change });
  const options = (list: Row[], label: (r: Row) => string) =>
    list.map((r) => ({ value: r.id, label: label(r) }));
  const propertyForm = (item?: Row) =>
    saveForm(
      item ? 'Edit property' : 'Add property',
      '/api/properties' + (item ? '/' + item.id : ''),
      [
        input('name', 'Property name'),
        input('address', 'Address / area'),
        input('district', 'District'),
        select('type', 'Property type', [
          { value: 'Residential', label: 'Residential' },
          { value: 'Commercial', label: 'Commercial' },
          { value: 'Mixed use', label: 'Mixed use' },
        ]),
        ...(!item
          ? [
              input('unit_count', 'Number of units', 'number'),
              input('unit_start', 'First unit number', 'number'),
              input('unit_padding', 'Number of digits', 'number'),
              input('unit_prefix', 'Unit prefix (optional)', undefined, false),
            ]
          : []),
        input('single_rent', 'Single room monthly rent (UGX)', 'number', !item),
        input('double_rent', 'Double room monthly rent (UGX)', 'number', false),
        ...(item ? [input('archived', 'Archive property', 'boolean', false)] : []),
      ],
      item
        ? { ...item, single_rent: item.single_rent || '', double_rent: item.double_rent || '' }
        : {
            type: 'Residential',
            unit_count: '1',
            unit_start: '1',
            unit_padding: '3',
            unit_prefix: '',
          },
      item ? 'PUT' : 'POST',
    );
  const unitForm = (item?: Row, property?: Row) => {
    if (!data?.properties.length) {
      setNotice('Add a property first.');
      return;
    }
    const first = property || data.properties[0];
    saveForm(
      item ? 'Edit unit' : 'Add unit',
      '/api/units' + (item ? '/' + item.id : ''),
      [
        ...(!item
          ? [
              select(
                'property_id',
                'Property',
                options(
                  data.properties.filter((r: Row) => !r.archived),
                  (r) => r.name,
                ),
              ),
            ]
          : []),
        input('number', 'Unit / room number'),
        select('unit_type', 'Room type', [
          { value: 'single', label: 'Single room' },
          { value: 'double', label: 'Double room' },
        ]),
        input('rent', 'Monthly reference rent (UGX)', 'number'),
        ...(item ? [input('unavailable', 'Mark unit unavailable', 'boolean', false)] : []),
      ],
      item
        ? { ...item }
        : { property_id: first.id, unit_type: 'single', rent: first.single_rent || '' },
      item ? 'PUT' : 'POST',
      (body: Row, key: string) => {
        if (key === 'unit_type' || key === 'property_id') {
          const selected = data.properties.find(
            (r: Row) => r.id === (body.property_id || item?.property_id),
          );
          const rate = selected?.[body.unit_type === 'double' ? 'double_rent' : 'single_rent'];
          body.rent = rate ? String(rate) : '';
        }
        return body;
      },
    );
  };
  const tenantForm = (item?: Row) =>
    saveForm(
      item ? 'Edit tenant' : 'Add tenant',
      '/api/tenants' + (item ? '/' + item.id : ''),
      [
        input('name', 'Tenant name'),
        input('phone', 'Telephone'),
        input('emergency_name', 'Emergency contact name', undefined, false),
        input('emergency_phone', 'Emergency telephone', undefined, false),
        input('notes', 'Notes (optional)', 'notes', false),
      ],
      item || {},
      item ? 'PUT' : 'POST',
    );
  const assign = () => {
    if (!data?.tenants.length || !data?.units.length) {
      setNotice('Register a tenant and a unit first.');
      return;
    }
    const units = data.units.filter(
      (u: Row) =>
        !u.unavailable &&
        !data.properties.find((r: Row) => r.id === u.property_id)?.archived &&
        !data.tenancies.some(
          (n: Row) => n.unit_id === u.id && (!n.end_date || n.end_date > data.today),
        ),
    );
    if (!units.length) {
      setNotice('No available rooms. End an existing assignment or add a room.');
      return;
    }
    saveForm(
      'Assign room',
      '/api/tenancies',
      [
        select(
          'tenant_id',
          'Tenant',
          options(data.tenants, (r) => r.name),
        ),
        select(
          'unit_id',
          'Rental unit',
          options(
            units,
            (r) =>
              (data.properties.find((p: Row) => p.id === r.property_id)?.name || '') +
              ' · ' +
              r.number,
          ),
        ),
        input('start_date', 'Move-in date (YYYY-MM-DD)'),
        input('billing_start', 'First billing date (YYYY-MM-DD)'),
        input('rent', 'Monthly rent', 'number'),
      ],
      {
        tenant_id: data.tenants[0].id,
        unit_id: units[0].id,
        start_date: data.today,
        billing_start: data.today,
        rent: units[0].rent,
        frequency: 1,
      },
      'POST',
      (body: Row, key: string) => {
        if (key === 'unit_id')
          body.rent = units.find((u: Row) => u.id === body.unit_id)?.rent || '';
        return body;
      },
    );
  };
  const showReceipt = async (id: string) =>
    setSheet({
      kind: 'receipt',
      title: 'Receipt',
      receipt: await client.request('/api/receipts/' + id),
    });
  const finishedRent = (receipt: Row) => {
    setSheet({ kind: 'receipt', title: 'Receipt', receipt });
    setNotice('Rent record saved.');
    refresh().catch(() =>
      setNotice('Receipt saved. Refresh the portfolio when your connection returns.'),
    );
  };
  const visibleTenants =
    data?.tenants.filter((r: Row) => r.name.toLowerCase().includes(query.toLowerCase())) || [];
  return (
    <SafeAreaProvider>
      <Ui.Provider value={{ p, t }}>
        <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
          <StatusBar style={prefs.dark ? 'light' : 'dark'} />
          {loading ? (
            <Loading />
          ) : !user ? (
            <Login signed={signed} notice={notice} />
          ) : (
            <>
              <View
                style={{
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderColor: p.line,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Txt big style={{ fontWeight: '800' }}>
                    Nyumba
                  </Txt>
                  <Txt muted>{user.name}</Txt>
                </View>
                <Btn secondary disabled={busy} onPress={() => act(refresh)}>
                  Refresh
                </Btn>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0 }}
                contentContainerStyle={{ padding: 12, gap: 8 }}
              >
                {tabs.map((name) => (
                  <Btn
                    key={name}
                    secondary={tab !== name}
                    onPress={() => {
                      setTab(name);
                      setQuery('');
                      setNotice('');
                    }}
                  >
                    {name}
                  </Btn>
                ))}
              </ScrollView>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                refreshControl={
                  <RefreshControl
                    refreshing={busy}
                    onRefresh={() => act(refresh)}
                    tintColor={p.accent}
                  />
                }
                contentContainerStyle={{ padding: 18, paddingBottom: 45 }}
              >
                {!!notice && (
                  <Card>
                    <Txt>{notice}</Txt>
                  </Card>
                )}
                {!data ? (
                  <>
                    <Loading />
                    <Btn onPress={() => act(refresh)}>Retry connection</Btn>
                  </>
                ) : (
                  <>
                    {tab === 'Overview' && (
                      <>
                        <Txt big style={{ fontWeight: '700', marginBottom: 15 }}>
                          Your portfolio, at a glance.
                        </Txt>
                        <Card>
                          <Txt muted>{t('Rent received')}</Txt>
                          <Txt big style={{ fontWeight: '800' }}>
                            {money(data.summary.cash)}
                          </Txt>
                          <Txt muted>Manually recorded · all time</Txt>
                        </Card>
                        <Card>
                          <Txt muted>{t('Outstanding rent')}</Txt>
                          <Txt big>{money(data.summary.balance)}</Txt>
                          <Txt muted>{money(data.summary.overdue)} overdue</Txt>
                        </Card>
                        <Card>
                          <Txt big>{data.summary.occupancy}% occupied</Txt>
                          <Txt>
                            {data.properties.length} properties · {data.units.length} units
                          </Txt>
                          <Txt muted>
                            {data.summary.occupied} occupied · {data.summary.vacant} vacant
                          </Txt>
                        </Card>
                        <Btn
                          onPress={() => setSheet({ kind: 'rent', title: 'Record rent received' })}
                        >
                          Record rent received
                        </Btn>
                        <Txt big style={{ marginVertical: 15 }}>
                          Recent records
                        </Txt>
                        {data.payments.slice(0, 5).map((payment: Row) => (
                          <Card key={payment.id}>
                            <Txt>
                              {payment.tenant_name} · {payment.unit}
                            </Txt>
                            <Txt>
                              {money(payment.amount)} · {payment.payment_date}
                            </Txt>
                            <Btn
                              secondary
                              onPress={() => act(() => showReceipt(payment.receipt_id))}
                            >
                              View receipt
                            </Btn>
                          </Card>
                        ))}
                      </>
                    )}
                    {tab === 'Properties' && (
                      <>
                        <Btn onPress={() => propertyForm()}>Add property</Btn>
                        <Btn secondary onPress={() => unitForm()}>
                          Add unit
                        </Btn>
                        <Btn secondary onPress={assign}>
                          Assign room
                        </Btn>
                        {data.properties.length === 0 && (
                          <Card>
                            <Txt>Add your first property and numbered units.</Txt>
                          </Card>
                        )}
                        {data.properties.map((property: Row) => (
                          <Card key={property.id}>
                            <Txt big>{property.name}</Txt>
                            <Txt muted>
                              {property.address} · {property.district}
                              {property.archived ? ' · Archived' : ''}
                            </Txt>
                            <Btn secondary onPress={() => propertyForm(property)}>
                              Edit property
                            </Btn>
                            {data.units
                              .filter((u: Row) => u.property_id === property.id)
                              .map((u: Row) => (
                                <Card key={u.id} style={{ backgroundColor: p.bg }}>
                                  <Txt style={{ fontWeight: '700' }}>
                                    Unit {u.number} ·{' '}
                                    {u.unit_type === 'double' ? 'Double room' : 'Single room'}
                                  </Txt>
                                  <Txt>{money(u.rent)} per month</Txt>
                                  <Txt muted>
                                    {data.tenancies
                                      .filter(
                                        (n: Row) =>
                                          n.unit_id === u.id &&
                                          (!n.end_date || n.end_date > data.today),
                                      )
                                      .map(
                                        (n: Row) =>
                                          data.tenants.find(
                                            (tenant: Row) => tenant.id === n.tenant_id,
                                          )?.name,
                                      )
                                      .join(', ') || (u.unavailable ? 'Unavailable' : 'Vacant')}
                                  </Txt>
                                  <Btn secondary onPress={() => unitForm(u)}>
                                    Edit unit
                                  </Btn>
                                </Card>
                              ))}
                            <Btn secondary onPress={() => unitForm(undefined, property)}>
                              Add unit
                            </Btn>
                          </Card>
                        ))}
                      </>
                    )}
                    {tab === 'Tenants' && (
                      <>
                        <Btn onPress={() => tenantForm()}>Add tenant</Btn>
                        <Btn secondary onPress={assign}>
                          Assign room
                        </Btn>
                        <Field label="Search tenants" value={query} onChange={setQuery} />
                        {visibleTenants.map((tenant: Row) => (
                          <Card key={tenant.id}>
                            <Txt big>{tenant.name}</Txt>
                            <Txt>{tenant.phone}</Txt>
                            {data.tenancies
                              .filter((n: Row) => n.tenant_id === tenant.id)
                              .map((n: Row) => {
                                const unit = data.units.find((u: Row) => u.id === n.unit_id);
                                return (
                                  <Card key={n.id} style={{ backgroundColor: p.bg }}>
                                    <Txt>
                                      {
                                        data.properties.find((r: Row) => r.id === unit?.property_id)
                                          ?.name
                                      }{' '}
                                      · {unit?.number}
                                    </Txt>
                                    <Txt muted>
                                      {n.start_date} → {n.end_date || 'Active'}
                                    </Txt>
                                    {(!n.end_date || n.end_date > data.today) && (
                                      <>
                                        <Btn
                                          secondary
                                          onPress={() =>
                                            saveForm(
                                              'Move out tenant',
                                              '/api/tenancies/' + n.id + '/end',
                                              [input('end_date', 'Move-out date (YYYY-MM-DD)')],
                                              { end_date: data.today },
                                            )
                                          }
                                        >
                                          Move out / end rental
                                        </Btn>
                                        <Btn
                                          secondary
                                          onPress={() =>
                                            saveForm(
                                              'Change rent',
                                              '/api/tenancies/' + n.id + '/rates',
                                              [
                                                input(
                                                  'effective_date',
                                                  'Future billing date (YYYY-MM-DD)',
                                                ),
                                                input(
                                                  'rent',
                                                  'New rent per full billing period (UGX)',
                                                  'number',
                                                ),
                                              ],
                                              {},
                                            )
                                          }
                                        >
                                          Change rent
                                        </Btn>
                                      </>
                                    )}
                                  </Card>
                                );
                              })}
                            <Btn secondary onPress={() => tenantForm(tenant)}>
                              Edit tenant
                            </Btn>
                            <Btn
                              secondary
                              onPress={() =>
                                setSheet({ kind: 'documents', title: 'Private documents', tenant })
                              }
                            >
                              Private documents
                            </Btn>
                          </Card>
                        ))}
                      </>
                    )}
                    {tab === 'Rent records' && (
                      <Rent
                        owner={user.id}
                        day={data.today}
                        charges={data.charges}
                        done={finishedRent}
                      />
                    )}
                    {tab === 'Receipts' && (
                      <>
                        <Txt big style={{ marginBottom: 14 }}>
                          Receipt history
                        </Txt>
                        <Txt muted>
                          Open the original receipt without recording another rent entry.
                        </Txt>
                        {data.payments.map((payment: Row) => (
                          <Card key={payment.id}>
                            <Txt style={{ fontWeight: '700' }}>
                              {payment.tenant_name} · {payment.unit}
                            </Txt>
                            <Txt>
                              {money(payment.amount)} · {payment.payment_date}
                            </Txt>
                            <Txt muted>
                              {payment.corrected
                                ? 'Corrected'
                                : payment.reversed
                                  ? 'Historical record'
                                  : 'Recorded'}
                            </Txt>
                            <Btn
                              secondary
                              onPress={() => act(() => showReceipt(payment.receipt_id))}
                            >
                              View receipt
                            </Btn>
                          </Card>
                        ))}
                      </>
                    )}
                    {tab === 'Reports' && (
                      <>
                        <Card>
                          <Txt big>Rent reports</Txt>
                          <Field
                            label="From date (optional, YYYY-MM-DD)"
                            value={from}
                            onChange={(v: string) => {
                              setFrom(v);
                              setReport(null);
                            }}
                          />
                          <Field
                            label="To date (optional, YYYY-MM-DD)"
                            value={to}
                            onChange={(v: string) => {
                              setTo(v);
                              setReport(null);
                            }}
                          />
                          <Btn
                            disabled={busy}
                            onPress={() =>
                              act(async () =>
                                setReport(
                                  await client.request(
                                    '/api/reports?' +
                                      new URLSearchParams({
                                        ...(from ? { from } : {}),
                                        ...(to ? { to } : {}),
                                      }),
                                  ),
                                ),
                              )
                            }
                          >
                            Load report
                          </Btn>
                        </Card>
                        {report && (
                          <Card>
                            <Txt>Rent received: {money(report.summary.cash)}</Txt>
                            <Txt>Outstanding: {money(report.summary.balance)}</Txt>
                            <Txt muted>
                              Cash follows actual payment dates. Balances reflect posted rent
                              charges.
                            </Txt>
                            <Btn
                              secondary
                              onPress={() =>
                                act(() =>
                                  client.file(
                                    '/api/reports/pdf?' +
                                      new URLSearchParams({
                                        ...(from ? { from } : {}),
                                        ...(to ? { to } : {}),
                                      }),
                                    'nyumba-report.pdf',
                                  ),
                                )
                              }
                            >
                              Share PDF report
                            </Btn>
                            <Btn
                              secondary
                              onPress={() =>
                                act(() =>
                                  client.file(
                                    '/api/export?' +
                                      new URLSearchParams({
                                        ...(from ? { from } : {}),
                                        ...(to ? { to } : {}),
                                      }),
                                    'nyumba-report.csv',
                                    'text/csv',
                                  ),
                                )
                              }
                            >
                              Export CSV
                            </Btn>
                          </Card>
                        )}
                      </>
                    )}
                    {tab === 'Settings' && (
                      <>
                        <Card>
                          <Txt big>{t('Settings')}</Txt>
                          <Choices
                            label="Language"
                            value={prefs.language}
                            onChange={(language: string) => savePrefs({ ...prefs, language })}
                            options={[
                              { value: 'en', label: 'English' },
                              { value: 'lg', label: 'Luganda' },
                            ]}
                          />
                          <Toggle
                            label="Dark appearance"
                            value={prefs.dark}
                            onChange={(value: boolean) => savePrefs({ ...prefs, dark: value })}
                          />
                          <Txt muted>Receipts are always generated in English.</Txt>
                        </Card>
                        <Card>
                          <Txt style={{ fontWeight: '700' }}>{user.email}</Txt>
                          <Btn
                            secondary
                            onPress={() =>
                              saveForm(
                                'Account details',
                                '/api/profile',
                                [input('name', 'Your full name'), input('phone', 'Telephone')],
                                { name: user.name, phone: user.phone },
                                'PUT',
                              )
                            }
                          >
                            Edit account details
                          </Btn>
                          <Btn
                            secondary
                            onPress={() =>
                              saveForm(
                                'Change password',
                                '/api/password',
                                [
                                  input('current_password', 'Current password', 'password'),
                                  input('new_password', 'New password', 'password'),
                                ],
                                {},
                              )
                            }
                          >
                            Change password
                          </Btn>
                          <Btn
                            secondary
                            onPress={() =>
                              act(() =>
                                client.file(
                                  '/api/account/export',
                                  'nyumba-account-export.json',
                                  'application/json',
                                ),
                              )
                            }
                          >
                            Export my account data
                          </Btn>
                          <Btn
                            danger
                            onPress={() =>
                              act(async () => {
                                await client.request('/api/logout', {});
                                await client.forgetToken();
                                setUser(null);
                                setData(null);
                                setSheet(null);
                              })
                            }
                          >
                            Sign out
                          </Btn>
                        </Card>
                        <Card>
                          <Txt muted>
                            Nyumba records rent already received outside the system. This app does
                            not process payments, reverse money or automatically send WhatsApp
                            messages. Your records are stored on Nyumba’s hosted backend. Internet
                            is required.
                          </Txt>
                        </Card>
                      </>
                    )}
                  </>
                )}
              </ScrollView>
              {sheet && (
                <Sheet title={sheet.title} close={() => setSheet(null)}>
                  {sheet.kind === 'form' && (
                    <Form
                      key={sheet.path + sheet.title}
                      fields={sheet.fields}
                      initial={sheet.initial}
                      change={sheet.change}
                      submit={async (body) => {
                        const result = await client.request(sheet.path, body, sheet.method);
                        setSheet(null);
                        if (sheet.path === '/api/password') {
                          await client.forgetToken();
                          setUser(null);
                          setData(null);
                          setNotice('Password changed. Sign in again.');
                        } else {
                          if (sheet.path === '/api/profile') setUser(result);
                          setNotice('Saved.');
                          await refresh();
                        }
                      }}
                    />
                  )}
                  {sheet.kind === 'rent' && (
                    <Rent
                      owner={user.id}
                      day={data?.today || ''}
                      charges={data?.charges || []}
                      done={finishedRent}
                    />
                  )}{' '}
                  {sheet.kind === 'receipt' && (
                    <>
                      <Receipt receipt={sheet.receipt} />
                      {!sheet.receipt.correction && !sheet.receipt.reversal && (
                        <Btn
                          secondary
                          onPress={() =>
                            saveForm(
                              'Correct record',
                              '/api/payments/' + sheet.receipt.payment_id + '/correct',
                              [
                                input('reason', 'Reason for correction'),
                                input('amount', 'Correct amount received (UGX)', 'number'),
                                input('payment_date', 'Actual payment date (YYYY-MM-DD)'),
                                input('period_start', 'Period starts on (YYYY-MM-DD)'),
                                input('period_end', 'Period ends on (YYYY-MM-DD)'),
                                input('notes', 'Notes (optional)', 'notes', false),
                              ],
                              {
                                amount: sheet.receipt.amount,
                                payment_date: sheet.receipt.payment_date,
                                period_start: sheet.receipt.period_start,
                                period_end: sheet.receipt.period_end,
                                notes: sheet.receipt.notes || '',
                                request_key: Crypto.randomUUID(),
                              },
                            )
                          }
                        >
                          Correct record
                        </Btn>
                      )}
                    </>
                  )}
                  {sheet.kind === 'documents' && (
                    <Documents tenant={sheet.tenant} available={!!config.storage_available} />
                  )}
                </Sheet>
              )}
            </>
          )}
        </SafeAreaView>
      </Ui.Provider>
    </SafeAreaProvider>
  );
}
