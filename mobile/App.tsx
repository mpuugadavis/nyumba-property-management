import React, { useEffect, useState } from 'react';
import { View, ScrollView, Alert, RefreshControl, Pressable } from 'react-native';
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
  WorkspaceHeader,
  BottomNav,
  Dashboard,
} from './src/ui';
import Rent from './src/Rent';
import Receipt from './src/Receipt';
import Documents from './src/Documents';
import Login from './src/Login';
import Hardware from './src/Hardware';
import AppUpdates from './src/AppUpdates';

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
    [tenantFilter, setTenantFilter] = useState('all'),
    [tenantSort, setTenantSort] = useState('name'),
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
          { value: 'Family house', label: 'Full family house' },
          { value: 'Commercial', label: 'Commercial' },
          { value: 'Mixed use', label: 'Mixed use' },
        ]),
        ...(!item
          ? [
              input('unit_count', 'Number of units', 'number'),
              input('unit_from', 'First unit reference (e.g. S001)'),
              input('unit_to', 'Last unit reference (e.g. S010)'),
            ]
          : []),
        input('single_rent', 'Single room monthly rent (UGX)', 'number', false),
        input('double_rent', 'Double room monthly rent (UGX)', 'number', false),
        input('house_rent', 'Full family house monthly rent (UGX)', 'number', false),
        ...(item ? [input('archived', 'Archive property', 'boolean', false)] : []),
      ],
      item
        ? { ...item, single_rent: item.single_rent || '', double_rent: item.double_rent || '' }
        : {
            type: 'Residential',
            unit_count: '1',
            unit_from: '001',
            unit_to: '001',
          },
      item ? 'PUT' : 'POST',
    );
  const unitForm = (item?: Row, property?: Row) => {
    if (!data?.properties.filter((r: Row) => !r.deleted_at).length) {
      setNotice('Add a property first.');
      return;
    }
    const first = property || data.properties.find((r: Row) => !r.archived);
    if (!first) {
      setNotice('Add or unarchive a property before adding units.');
      return;
    }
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
          { value: 'house', label: 'Full family house' },
        ]),
        input('rent', 'Monthly reference rent (UGX)', 'number'),
        ...(item ? [input('unavailable', 'Mark unit unavailable', 'boolean', false)] : []),
      ],
      item
        ? { ...item }
        : {
            property_id: first.id,
            unit_type: first.type === 'Family house' ? 'house' : 'single',
            rent: (first.type === 'Family house' ? first.house_rent : first.single_rent) || '',
          },
      item ? 'PUT' : 'POST',
      (body: Row, key: string) => {
        if (key === 'unit_type' || key === 'property_id') {
          const selected = data.properties.find(
            (r: Row) => r.id === (body.property_id || item?.property_id),
          );
          const rate =
            selected?.[
              body.unit_type === 'house'
                ? 'house_rent'
                : body.unit_type === 'double'
                  ? 'double_rent'
                  : 'single_rent'
            ];
          body.rent = rate ? String(rate) : '';
        }
        return body;
      },
    );
  };
  const tenantForm = (item?: Row) => {
    const portfolio = data;
    if (!portfolio) return;
    const rooms = portfolio.units.filter(
      (u: Row) =>
        !u.unavailable &&
        !portfolio.properties.find((p: Row) => p.id === u.property_id)?.archived &&
        !portfolio.tenancies.some(
          (n: Row) => n.unit_id === u.id && (!n.end_date || n.end_date > portfolio.today),
        ),
    );
    if (!item && !rooms.length) {
      setNotice('Add an available room before registering a new tenant and recording cash rent.');
      setTab('Properties');
      return;
    }
    saveForm(
      item ? 'Edit tenant' : 'Add tenant and record cash rent',
      '/api/tenants' + (item ? '/' + item.id : ''),
      [
        input('name', 'Tenant name'),
        input('phone', 'Telephone'),
        ...(!item
          ? [
              select('unit_id', 'Room / unit', [
                { value: '', label: 'Choose a room' },
                ...rooms.map((u: Row) => ({
                  value: u.id,
                  label:
                    (portfolio.properties.find((p: Row) => p.id === u.property_id)?.name || '') +
                    ' · ' +
                    u.number +
                    ' · ' +
                    money(u.rent) +
                    '/month',
                })),
              ]),
              input('start_date', 'Move-in date (YYYY-MM-DD)'),
            ]
          : []),
        input('emergency_name', 'Emergency contact name', undefined, false),
        input('emergency_phone', 'Emergency telephone', undefined, false),
        input('notes', 'Notes (optional)', 'notes', false),
      ],
      item || { unit_id: '', start_date: portfolio.today },
      item ? 'PUT' : 'POST',
    );
  };
  const rentFor = async (id: string) => {
    const rental = await client.request('/api/tenancies/' + id + '/rent-context');
    setSheet({ kind: 'rent', title: 'Record cash rent received', initialRental: rental });
  };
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
      setNotice('Receipt saved. Refresh the properties when your connection returns.'),
    );
  };
  const visibleTenants = (data?.tenants || [])
    .filter(
      (r: Row) =>
        r.name.toLowerCase().includes(query.toLowerCase()) &&
        (tenantFilter === 'all' ||
          (tenantFilter === 'outstanding' ? r.outstanding_balance > 0 : !r.outstanding_balance)),
    )
    .sort((a: Row, b: Row) =>
      tenantSort === 'balance'
        ? (b.outstanding_balance || 0) - (a.outstanding_balance || 0) ||
          a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name),
    );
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
              <WorkspaceHeader
                name={user.estate_name || user.name}
                busy={busy}
                refresh={() => act(refresh)}
              />
              <ScrollView
                keyboardShouldPersistTaps="handled"
                refreshControl={
                  <RefreshControl
                    refreshing={busy}
                    onRefresh={() => act(refresh)}
                    tintColor={p.accent}
                  />
                }
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 17, paddingTop: 25, paddingBottom: 28 }}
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
                        <Dashboard
                          data={data}
                          onOutstanding={() => {
                            setTab('Tenants');
                            setTenantFilter('outstanding');
                            setTenantSort('balance');
                            setQuery('');
                          }}
                        />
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
                        {data.properties.filter((r: Row) => !r.deleted_at).length === 0 && (
                          <Card>
                            <Txt>Add your first property and numbered units.</Txt>
                          </Card>
                        )}
                        {data.properties
                          .filter((r: Row) => !r.deleted_at)
                          .map((property: Row) => (
                            <Card key={property.id}>
                              <Txt big>{property.name}</Txt>
                              <Txt muted>
                                {property.address} · {property.district}
                                {property.archived ? ' · Archived' : ''}
                              </Txt>
                              <Btn secondary onPress={() => propertyForm(property)}>
                                Edit property
                              </Btn>
                              <Btn
                                secondary
                                onPress={() =>
                                  saveForm(
                                    'Add numbered units: ' + property.name,
                                    '/api/properties/' + property.id + '/units/batch',
                                    [
                                      input('unit_count', 'Number of units', 'number'),
                                      input('unit_from', 'First unit reference (S001)'),
                                      input('unit_to', 'Last unit reference (S010)'),
                                      select('unit_type', 'Unit type', [
                                        { value: 'single', label: 'Single room' },
                                        { value: 'double', label: 'Double room' },
                                        { value: 'house', label: 'Full family house' },
                                      ]),
                                      input('rent', 'Monthly rent per unit (UGX)', 'number', false),
                                    ],
                                    {
                                      unit_count: '1',
                                      unit_from: 'S001',
                                      unit_to: 'S001',
                                      unit_type: 'single',
                                    },
                                  )
                                }
                              >
                                Add numbered units
                              </Btn>
                              <Btn
                                secondary
                                onPress={() =>
                                  saveForm(
                                    'Delete property: ' + property.name,
                                    '/api/properties/' + property.id,
                                    [input('password', 'Confirm your password', 'password')],
                                    {},
                                    'DELETE',
                                  )
                                }
                              >
                                Delete property
                              </Btn>
                              {data.units
                                .filter((u: Row) => u.property_id === property.id)
                                .map((u: Row) => (
                                  <Card key={u.id} style={{ backgroundColor: p.bg }}>
                                    <Txt style={{ fontWeight: '700' }}>
                                      Unit {u.number} ·{' '}
                                      {u.unit_type === 'house'
                                        ? 'Full family house'
                                        : u.unit_type === 'double'
                                          ? 'Double room'
                                          : 'Single room'}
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
                        <Choices
                          label="Show tenants"
                          value={tenantFilter}
                          onChange={setTenantFilter}
                          options={[
                            { value: 'all', label: 'All tenants' },
                            { value: 'outstanding', label: 'With outstanding rent' },
                            { value: 'clear', label: 'No outstanding rent' },
                          ]}
                        />
                        <Choices
                          label="Sort tenants"
                          value={tenantSort}
                          onChange={setTenantSort}
                          options={[
                            { value: 'name', label: 'Name A–Z' },
                            { value: 'balance', label: 'Highest balance first' },
                          ]}
                        />
                        <Field label="Search tenants" value={query} onChange={setQuery} />
                        {!visibleTenants.length && (
                          <Card>
                            <Txt>No tenants match this filter.</Txt>
                          </Card>
                        )}
                        {visibleTenants.map((tenant: Row) => (
                          <Card key={tenant.id}>
                            <Txt big>{tenant.name}</Txt>
                            <Txt>{tenant.phone}</Txt>
                            <Txt>
                              {tenant.outstanding_balance > 0
                                ? 'Unpaid balance: ' + money(tenant.outstanding_balance)
                                : 'No outstanding rent'}
                            </Txt>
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
                                          disabled={busy}
                                          onPress={() => act(() => rentFor(n.id))}
                                        >
                                          Record cash received
                                        </Btn>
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
                        <AppUpdates />
                        <Hardware />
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
                                [
                                  input('name', 'Your full name'),
                                  input('estate_name', 'Estate name (receipt header)'),
                                  input('phone', 'Telephone'),
                                ],
                                {
                                  name: user.name,
                                  estate_name: user.estate_name || user.name,
                                  phone: user.phone,
                                },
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
              <BottomNav
                tab={tab}
                select={(name: string) => {
                  setTab(name);
                  setQuery('');
                  setNotice('');
                }}
              />
              {sheet && (
                <Sheet title={sheet.title} close={() => setSheet(null)}>
                  {sheet.method === 'DELETE' && (
                    <Txt>
                      Delete this property from your list. Rent history and receipts will be kept.
                      Move out all current and future tenants first. Enter your password to confirm.
                    </Txt>
                  )}
                  {sheet.kind === 'form' && (
                    <Form
                      key={sheet.path + sheet.title}
                      fields={sheet.fields}
                      label={
                        sheet.method === 'DELETE'
                          ? 'Delete property'
                          : sheet.path === '/api/tenants' && sheet.method === 'POST'
                            ? 'Save tenant and record cash rent'
                            : 'Save'
                      }
                      initial={sheet.initial}
                      change={sheet.change}
                      submit={async (body) => {
                        const result = await client.request(sheet.path, body, sheet.method);
                        setSheet(null);
                        if (
                          (sheet.path === '/api/tenants' && result.tenancy_id) ||
                          sheet.path === '/api/tenancies'
                        ) {
                          setNotice('Tenant and room saved. Record the cash already received.');
                          await refresh().catch(() =>
                            setNotice(
                              'Tenant saved. Refresh the properties when the connection returns.',
                            ),
                          );
                          try {
                            await rentFor(result.tenancy_id || result.id);
                          } catch {
                            setNotice(
                              'Tenant and room saved. Open their tenant card to record rent when the connection returns.',
                            );
                          }
                          return;
                        }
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
                      initialRental={sheet.initialRental}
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
