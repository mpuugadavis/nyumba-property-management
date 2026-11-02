import React, { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { client, Row, money, draftKey, ApiError } from './api';
import { Card, Txt, Btn, Field, Toggle, useUi } from './ui';

export default function Rent({
  owner,
  day,
  charges,
  done,
  initialRental,
}: {
  initialRental?: Row;
  owner: string;
  day: string;
  charges: Row[];
  done: (r: Row) => void;
}) {
  const { t } = useUi();
  const [q, setQ] = useState(initialRental?.tenant_name || ''),
    [matches, setMatches] = useState<Row[]>([]),
    [rental, setRental] = useState<Row | null>(initialRental || null),
    [amount, setAmount] = useState(''),
    [paid, setPaid] = useState(day),
    [notes, setNotes] = useState(''),
    [auto, setAuto] = useState(!initialRental || Number(initialRental.frequency) === 1),
    [showBalances, setShowBalances] = useState(false),
    [start, setStart] = useState(initialRental?.suggested_period_start || ''),
    [end, setEnd] = useState(initialRental?.suggested_period_end || ''),
    [draft, setDraft] = useState<Row | null>(null),
    [preview, setPreview] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [checked, setChecked] = useState(false);
  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(draftKey(owner))
      .then((raw) => {
        if (active && raw) setDraft(JSON.parse(raw));
      })
      .catch(() =>
        setError(
          'Could not restore a pending rent entry. Check saved records before entering rent.',
        ),
      );
    return () => {
      active = false;
    };
  }, [owner]);
  useEffect(() => {
    if (q.trim().length < 2 || rental) {
      setMatches([]);
      return;
    }
    let active = true;
    const timer = setTimeout(
      () =>
        client
          .request('/api/tenants/search?q=' + encodeURIComponent(q.trim()))
          .then((r) => {
            if (active) setMatches(r.tenants);
          })
          .catch((e) => {
            if (active) setError(e.message);
          }),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, rental]);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const persist = async (d: Row) => {
    await SecureStore.setItemAsync(draftKey(owner), JSON.stringify(d));
    setDraft(d);
  };
  const clear = async () => {
    await SecureStore.deleteItemAsync(draftKey(owner));
    setDraft(null);
    setPreview(null);
    setChecked(false);
  };
  const check = async () => {
    if (!draft) return;
    try {
      const receipt = await client.request('/api/payments/requests/' + draft.body.request_key);
      await clear();
      done(receipt);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        setChecked(true);
        setError(
          'No saved receipt was found for this request. You can retry this same entry safely.',
        );
      } else throw e;
    }
  };
  if (draft?.submitted)
    return (
      <>
        <Card>
          <Txt big>Check your pending rent entry</Txt>
          <Txt>
            {draft.label} · {money(draft.body.amount)}
          </Txt>
          <Txt muted>
            This entry was submitted. Check for its receipt before entering any other rent. Retrying
            uses the same request identity.
          </Txt>
          <Btn disabled={busy} onPress={() => act(check)}>
            Check for saved receipt
          </Btn>
          {checked && (
            <Btn
              disabled={busy}
              onPress={() =>
                act(async () => {
                  const receipt = await client.request('/api/payments', draft.body);
                  await clear();
                  done(receipt);
                })
              }
            >
              Retry this same entry
            </Btn>
          )}
        </Card>
        {error && <Txt>{error}</Txt>}
      </>
    );
  return (
    <>
      {draft && !preview && (
        <Card>
          <Txt>Pending rent preview: {draft.label}</Txt>
          <Btn
            disabled={busy}
            onPress={() =>
              act(async () => setPreview(await client.request('/api/payments/preview', draft.body)))
            }
          >
            Resume preview
          </Btn>
          <Btn secondary disabled={busy} onPress={() => act(clear)}>
            Discard unsaved draft
          </Btn>
        </Card>
      )}
      {!preview && (!draft || !draft.body) && (
        <Card>
          <Txt muted>
            Record cash already received from the tenant. The room rate determines the months
            covered and the end date.
          </Txt>
          <Field
            label="Tenant name"
            value={q}
            onChange={(value: string) => {
              setQ(value);
              setRental(null);
              setError('');
            }}
            placeholder="Search a registered tenant"
          />
          {matches.map((tenant) => (
            <Card key={tenant.id}>
              <Txt style={{ fontWeight: '700' }}>
                {tenant.name} · {tenant.phone}
              </Txt>
              {tenant.rentals
                .filter((n: Row) => !n.end_date || n.end_date > day)
                .map((n: Row) => (
                  <Btn
                    key={n.id}
                    secondary
                    onPress={() => {
                      setRental({ ...n, tenant_id: tenant.id, tenant_name: tenant.name });
                      setQ(tenant.name);
                      setAuto(n.frequency === 1);
                      setStart(n.suggested_period_start);
                      setEnd(n.suggested_period_end);
                      setMatches([]);
                    }}
                  >
                    {n.property + ' · ' + n.unit + ' · ' + money(n.rent)}
                  </Btn>
                ))}
              {!tenant.rentals.length && <Txt muted>Assign a room before recording rent.</Txt>}
            </Card>
          ))}
          {rental && (
            <>
              <Card>
                <Txt style={{ fontWeight: '700' }}>{rental.tenant_name}</Txt>
                <Txt>
                  {rental.property} · {rental.unit}
                </Txt>
                <Txt>
                  {money(rental.rent)} per {rental.frequency === 1 ? 'month' : 'billing period'}
                </Txt>
                <Txt muted>
                  {rental.previous_period_end
                    ? 'Previous coverage ends on ' +
                      rental.previous_period_end +
                      '. The next period continues from that date.'
                    : 'First coverage starts on the actual payment date.'}
                </Txt>
              </Card>
              <Field
                label="Cash already received (UGX)"
                number
                value={amount}
                onChange={setAmount}
              />
              <Field
                label="Date cash was received"
                value={paid}
                onChange={setPaid}
                placeholder="YYYY-MM-DD"
              />
              <Field label="Notes (optional)" value={notes} onChange={setNotes} multiline />
              {rental.frequency === 1 && (
                <Toggle
                  label="Calculate months and end date automatically"
                  value={auto}
                  onChange={setAuto}
                />
              )}
              {!auto && (
                <>
                  <Field label="Period starts on" value={start} onChange={setStart} />
                  <Field label="Period ends on" value={end} onChange={setEnd} />
                </>
              )}
              {rental.previous_period_end &&
                charges.some((c) => c.tenancy_id === rental.id && c.balance > 0) && (
                  <Btn secondary onPress={() => setShowBalances(!showBalances)}>
                    {showBalances
                      ? 'Hide earlier balances'
                      : 'Record cash against an earlier balance'}
                  </Btn>
                )}
              {showBalances && (
                <>
                  <Txt muted>
                    For an earlier unpaid balance, choose its period below. New months do not erase
                    earlier arrears.
                  </Txt>
                  {charges
                    .filter((c) => c.tenancy_id === rental.id && c.balance > 0)
                    .map((c) => (
                      <Btn
                        key={c.id}
                        secondary
                        onPress={() => {
                          setAuto(false);
                          setStart(c.period_start);
                          setEnd(c.period_end);
                        }}
                      >
                        {c.period_start + ' → ' + c.period_end + ' · ' + money(c.balance)}
                      </Btn>
                    ))}
                </>
              )}
              <Btn
                disabled={busy}
                onPress={() =>
                  act(async () => {
                    if (notes.length > 1000) throw Error('Keep notes within 1,000 characters.');
                    const body: Row = {
                      tenancy_id: rental.id,
                      tenant_id: rental.tenant_id,
                      amount: Number(amount),
                      payment_date: paid,
                      notes,
                      auto_period: auto,
                      request_key: Crypto.randomUUID(),
                      ...(!auto ? { period_start: start, period_end: end } : {}),
                    };
                    const next = {
                      body,
                      label: rental.tenant_name + ' · ' + rental.unit,
                      submitted: false,
                    };
                    await persist(next);
                    setPreview(await client.request('/api/payments/preview', body));
                  })
                }
              >
                Preview receipt
              </Btn>
            </>
          )}
        </Card>
      )}
      {preview && draft && (
        <Card>
          <Txt big>{t('Preview receipt')}</Txt>
          <Txt>{draft.label}</Txt>
          <Txt>Cash received: {money(draft.body.amount)}</Txt>
          {preview.months_covered != null && (
            <Txt>
              Months: {preview.months_covered} ·{' '}
              {preview.rate_schedule
                ? 'Scheduled rent rates apply'
                : money(preview.monthly_rate) + ' per month'}
            </Txt>
          )}
          <Txt>
            Period: {preview.period_start} to {preview.period_end}
          </Txt>
          <Txt style={{ fontWeight: '700' }}>
            Balance: {preview.remaining === 0 ? 'Nil' : money(preview.remaining)}
          </Txt>
          <Txt muted>
            Other unpaid rent for this rental (including this period):{' '}
            {money(preview.portfolio_remaining)}
          </Txt>
          <Btn
            disabled={busy}
            onPress={() =>
              act(async () => {
                const submitted: Row = { ...draft, submitted: true };
                await persist(submitted);
                setPreview(null);
                const receipt = await client.request('/api/payments', submitted.body);
                await clear();
                done(receipt);
              })
            }
          >
            Save rent record
          </Btn>
          <Btn secondary disabled={busy} onPress={() => act(clear)}>
            Edit unsaved details
          </Btn>
        </Card>
      )}
      {error && (
        <Card>
          <Txt style={{ color: '#BD4444' }}>{error}</Txt>
          {draft && !draft.submitted && !preview && (
            <Btn secondary onPress={() => act(clear)}>
              Discard unsaved draft
            </Btn>
          )}
        </Card>
      )}
    </>
  );
}
