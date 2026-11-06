import React, { useEffect, useRef, useState } from 'react';
import { PasswordInput } from './password-input';
import { isNyumbaAndroid } from './site-entry';
import {
  OfflineVault,
  readEnvelope,
  prepareOfflineShell,
  projected,
  wireCommand,
} from './offline-store';
const day = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
const recordNames: Record<string, string> = {
  rent: 'Rent received',
  deposit: 'Deposit entry',
  tenants: 'New tenant',
  properties: 'New property',
  units: 'New room or house',
};
async function request(path: string, body?: any) {
  const response = await fetch(
    '/api/' + path,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(Error(result.error || 'Unable to sync'), {
      status: response.status,
      code: result.code,
    });
  return result;
}
function Input({ label, name, type = 'text', value = '', required = true, ...rest }: any) {
  return (
    <label>
      {label}
      {type === 'password' ? (
        <PasswordInput name={name} defaultValue={value} required={required} {...rest} />
      ) : (
        <input name={name} type={type} defaultValue={value} required={required} {...rest} />
      )}
    </label>
  );
}
export function OfflineHub({ user, subscription, onSynced }: any) {
  const [rentalChoice, setRentalChoice] = useState('');
  const [exists, setExists] = useState(false),
    [vault, setVault] = useState<OfflineVault | null>(null),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [kind, setKind] = useState('rent'),
    [editing, setEditing] = useState<any>(null),
    [discard, setDiscard] = useState<any>(null);
  const running = useRef(false),
    editRef = useRef<any>(null);
  editRef.current = editing || discard;
  useEffect(() => {
    void readEnvelope()
      .then((v) => setExists(!!v))
      .catch(() =>
        setError('Browser storage is unavailable. Offline entries need device storage.'),
      );
  }, []);
  const redraw = () => setVersion((n) => n + 1);
  async function persist(v: OfflineVault) {
    try {
      await v.save();
      redraw();
    } catch (e: any) {
      setVault(null);
      throw Error(e.message + ' Unlock the workspace again before continuing.');
    }
  }
  async function task(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e: any) {
      setError(e.message || 'Unable to connect. Entries remain on this device.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function refresh(v: OfflineVault) {
    const profile = await request('me');
    if (profile.id !== v.data.owner || profile.is_admin || profile.role === 'tenant')
      throw Error('Sign in to the original landlord account before syncing this workspace.');
    const latest = await request('offline/bootstrap');
    if (latest.owner_id !== v.data.owner)
      throw Error(
        'The signed-in account changed. Sign in to the original landlord before refreshing.',
      );
    v.data.portfolio = latest.portfolio;
    v.data.contexts = latest.contexts;
    v.data.unit_contexts = latest.unit_contexts;
    v.data.rent_contexts = latest.rent_contexts;
    v.data.captured_at = latest.captured_at;
    v.data.accepted = [];
    if (!v.data.queue.length) v.data.aliases = {};
    await persist(v);
  }
  async function sync(v: OfflineVault) {
    const profile = await request('me');
    if (profile.id !== v.data.owner || profile.is_admin || profile.role === 'tenant')
      throw Error('Sign in to the original landlord account before syncing this workspace.');
    while (v.data.queue.length) {
      const entry = v.data.queue[0];
      entry.sent = true;
      entry.error = '';
      await persist(v);
      let result;
      try {
        result = await request('offline/sync', wireCommand(entry, v.data.owner));
      } catch (e: any) {
        entry.error =
          e.message || 'Connection lost. Retry to check whether this entry reached Nyumba.';
        entry.rejected =
          [400, 403, 404, 409].includes(e.status) && e.code !== 'offline_payload_changed';
        await persist(v);
        throw e;
      }
      if (result.record?.id) v.data.aliases[`local:${entry.id}:id`] = result.record.id;
      if (result.record?.tenancy_id)
        v.data.aliases[`local:${entry.id}:tenancy_id`] = result.record.tenancy_id;
      if (result.tenancy_id && result.context) v.data.contexts[result.tenancy_id] = result.context;
      v.data.queue.shift();
      v.data.accepted.push({
        ...wireCommand(entry),
        receipt_number: entry.kind === 'rent' ? result.record.number : null,
      });
      await persist(v);
    }
    await refresh(v);
    await onSynced?.();
    setNotice(
      'All saved offline entries are synced. Official receipts are now available in Receipts.',
    );
  }
  useEffect(() => {
    const online = () => {
      if (vault && !running.current && !editRef.current) void task(() => sync(vault));
    };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [vault]);
  const data = vault?.data,
    p = data ? projected(data) : null;
  const available =
    !!data?.portfolio.subscription.offline_enabled &&
    (!user || subscription?.offline_enabled) &&
    (data.portfolio.subscription.name === 'Nyumba Lifetime' ||
      Date.parse(data.portfolio.subscription.offline_until + 'T00:00:00+03:00') > Date.now());
  const resolve = (id: string) => data?.aliases[id] || id;
  const label = (id: string) => {
    const t = p?.tenancies.find((r: any) => r.id === resolve(id));
    return `${p?.tenants.find((n: any) => n.id === t?.tenant_id)?.name || 'Pending tenant'} · ${p?.units.find((u: any) => u.id === t?.unit_id)?.number || 'Pending room'}`;
  };
  const active =
    p?.tenancies.filter(
      (t: any) =>
        !t.cancelled_at &&
        (!t.end_date || t.end_date > day()) &&
        p.tenants.find((n: any) => n.id === t.tenant_id)?.lifecycle !== 'archived',
    ) || [];
  function expectedFor(body: any, id: string) {
    const queue = data?.queue || [],
      index = queue.findIndex((c) => c.id === id);
    const prior = [...(index < 0 ? queue : queue.slice(0, index))]
      .reverse()
      .find((c) => c.body.tenancy_id && resolve(c.body.tenancy_id) === resolve(body.tenancy_id));
    if (prior) return { after: prior.id };
    const local = /^local:([a-f0-9-]{36}):tenancy_id$/.exec(body.tenancy_id || '');
    return local && !data?.aliases[body.tenancy_id]
      ? { after: local[1] }
      : data?.contexts[resolve(body.tenancy_id)];
  }
  return (
    <section className={user ? 'panel admin-section offline-hub' : 'offline-shell offline-hub'}>
      <span className="eyebrow">PLUS · PRO · LIFETIME</span>
      <h2>Offline workspace</h2>
      <p>
        Save entries on this device without internet, then sync them to your landlord account.
        Connect once to prepare this device.
      </p>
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
      {!vault && (
        <>
          {!exists && user && !subscription?.offline_enabled && (
            <p className="notice">Offline entry is included with Nyumba Plus and Nyumba Pro.</p>
          )}
          {(exists || !user || subscription?.offline_enabled) && (
            <form
              className="business-form"
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget),
                  password = String(fields.get('passphrase'));
                void task(async () => {
                  if (exists) {
                    const opened = await OfflineVault.open(password);
                    if (user && opened.data.owner !== user.id)
                      throw Error(
                        'This offline workspace belongs to a different landlord. Sign in to that account to sync it.',
                      );
                    setVault(opened);
                    setNotice(
                      'Offline workspace unlocked. Entries stay on this device until synced.',
                    );
                    if (navigator.onLine) await sync(opened);
                  } else {
                    if (!user)
                      throw Error('Sign in online and enable offline access in Settings first.');
                    if (password !== fields.get('confirm'))
                      throw Error('The offline passphrases do not match.');
                    const latest = await request('offline/bootstrap');
                    if (latest.owner_id !== user.id)
                      throw Error(
                        'The signed-in account changed. Reopen Settings for the current landlord before preparing offline access.',
                      );
                    await prepareOfflineShell();
                    const opened = await OfflineVault.create(
                      {
                        owner: user.id,
                        profile: { id: user.id, name: user.name, estate_name: user.estate_name },
                        ...latest,
                        queue: [],
                        accepted: [],
                        aliases: {},
                      },
                      password,
                    );
                    setVault(opened);
                    setExists(true);
                    setNotice(
                      'This device is ready for offline entry. Keep your offline passphrase safe.',
                    );
                  }
                });
              }}
            >
              <Input
                label="Offline passphrase"
                name="passphrase"
                type="password"
                minLength={10}
                maxLength={128}
                autoComplete="off"
              />
              {!exists && user && (
                <>
                  <Input
                    label="Confirm offline passphrase"
                    name="confirm"
                    type="password"
                    minLength={10}
                    maxLength={128}
                    autoComplete="off"
                  />
                  <p className="muted">
                    Use a trusted device. This passphrase encrypts your saved tenant and rent data;
                    it is never sent to Nyumba. Keep an encrypted backup before clearing browser
                    data. Private ID uploads are not saved offline.
                  </p>
                </>
              )}
              <button className="primary" disabled={busy}>
                {busy ? 'Opening…' : exists ? 'Unlock offline workspace' : 'Prepare offline access'}
              </button>
              {!exists && (
                <details>
                  <summary>Restore an encrypted offline backup</summary>
                  <p>
                    Enter its offline passphrase above and choose the backup file. Restoration does
                    not upload entries to another account.
                  </p>
                  <input name="backup" type="file" accept=".json,application/json" />
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={(e) => {
                      const form = e.currentTarget.form!;
                      if (!form.reportValidity()) return;
                      const fields = new FormData(form),
                        file = fields.get('backup') as File;
                      void task(async () => {
                        if (!file?.size || file.size > 20 * 1024 * 1024)
                          throw Error('Choose an encrypted offline backup smaller than 20 MB.');
                        await prepareOfflineShell();
                        const restored = await OfflineVault.restore(
                          JSON.parse(await file.text()),
                          String(fields.get('passphrase')),
                        );
                        if (user && restored.data.owner !== user.id) {
                          setExists(true);
                          throw Error(
                            'This backup belongs to a different landlord. Sign in to the original account to sync it.',
                          );
                        }
                        setVault(restored);
                        setExists(true);
                        setNotice(
                          'Encrypted backup restored. Check the pending entries before syncing.',
                        );
                      });
                    }}
                  >
                    Restore backup
                  </button>
                </details>
              )}
            </form>
          )}
          {!user && (
            <p>
              <a href="/?view=login">Return to online sign-in</a>
            </p>
          )}
        </>
      )}
      {vault && data && p && (
        <>
          <h3>{data.profile.estate_name || data.profile.name}</h3>
          <p className="muted">
            Last online refresh:{' '}
            {new Date(data.captured_at).toLocaleString('en-UG', { timeZone: 'Africa/Kampala' })} ·{' '}
            {data.queue.length} entries waiting to sync
          </p>
          {!available && (
            <p className="notice">
              Offline entry has reached this saved plan’s expiry. Pending entries remain safe.
              Connect and renew the plan to continue syncing.
            </p>
          )}
          <div className="offline-actions">
            <button
              className="primary"
              disabled={busy || !!editing || !!discard}
              onClick={() => void task(() => sync(vault))}
            >
              Sync now
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setVault(null);
                setEditing(null);
                setNotice(
                  'Offline workspace locked. Saved entries remain encrypted on this device.',
                );
              }}
            >
              Lock workspace
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  const envelope = await readEnvelope();
                  if (!envelope?.cipher)
                    throw Error(
                      'The saved offline workspace is unavailable. Do not clear device storage while entries are waiting to sync.',
                    );
                  const device = (window as any).NyumbaDevice;
                  if (device?.saveOfflineBackup) {
                    device.saveOfflineBackup(JSON.stringify(envelope));
                    setNotice('Choose where to save the encrypted offline backup.');
                    return;
                  }
                  if (isNyumbaAndroid(navigator.userAgent))
                    throw Error(
                      'Install Nyumba Android 0.8 or newer to save encrypted backups. Your pending entries remain protected on this device.',
                    );
                  const link = document.createElement('a'),
                    url = URL.createObjectURL(
                      new Blob([JSON.stringify(envelope)], { type: 'application/json' }),
                    );
                  link.href = url;
                  link.download = 'Nyumba-encrypted-offline-' + day() + '.json';
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              Download encrypted backup
            </button>
          </div>
          <p className="muted">
            Entries sync automatically when this unlocked workspace reconnects. If you close it,
            unlock it again to sync. Receipts, balances and coverage dates become official after
            server confirmation.
          </p>
          <label>
            Record type
            <select
              value={kind}
              disabled={busy || !!editing}
              onChange={(e) => {
                setKind(e.target.value);
                setRentalChoice('');
              }}
            >
              {[
                ['rent', 'Rent received'],
                ['deposit', 'Deposit entry'],
                ['tenants', 'New tenant and room assignment'],
                ['properties', 'New property'],
                ['units', 'New room or house'],
              ].map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <form
            key={editing?.id || kind}
            className="business-form offline-entry-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                body: any = Object.fromEntries(new FormData(form));
              delete body.reviewed;
              void task(async () => {
                const id = editing?.id || crypto.randomUUID();
                const entry = {
                  id,
                  kind,
                  body,
                  expected: ['rent', 'deposit'].includes(kind)
                    ? expectedFor(body, id)
                    : kind === 'tenants' && body.unit_id
                      ? body.unit_id.startsWith('local:') && !data.aliases[body.unit_id]
                        ? { unit_after: body.unit_id.split(':')[1] }
                        : data.unit_contexts[resolve(body.unit_id)]
                      : null,
                };
                if (data.queue.length >= 1000 && !editing)
                  throw Error('Sync this device before adding more entries.');
                if (editing) {
                  const index = data.queue.findIndex((c) => c.id === id);
                  if (index < 0) throw Error('This offline entry has already been removed.');
                  data.queue[index] = entry;
                } else data.queue.push(entry);
                await persist(vault);
                setEditing(null);
                form.reset();
                setRentalChoice('');
                setNotice('Saved on this device. This entry is waiting to sync.');
              });
            }}
          >
            {editing && (
              <p className="notice">
                Review the latest online room and financial details before saving this corrected
                entry. It has not been accepted by the server.
              </p>
            )}
            {kind === 'properties' && (
              <>
                <Input label="Property name" name="name" value={editing?.body.name} />
                <Input label="District" name="district" value={editing?.body.district} />
                <Input
                  label="Physical address / area"
                  name="address"
                  value={editing?.body.address}
                />
                <label>
                  Property type
                  <select name="type" defaultValue={editing?.body.type || 'Residential'}>
                    {['Residential', 'Mixed use', 'Commercial', 'Family house'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {kind === 'units' && (
              <>
                <label>
                  Property
                  <select
                    name="property_id"
                    defaultValue={editing?.body.property_id || ''}
                    required
                  >
                    <option value="">Choose property</option>
                    {p.properties
                      .filter((r: any) => !r.deleted_at && !r.archived)
                      .map((r: any) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </label>
                <Input label="Unit reference" name="number" value={editing?.body.number} />
                <label>
                  Unit type
                  <select name="unit_type" defaultValue={editing?.body.unit_type || 'single'}>
                    {[
                      ['single', 'Single room'],
                      ['double', 'Double room'],
                      ['house', 'Full family house'],
                      ['commercial', 'Commercial house'],
                    ].map(([v, title]) => (
                      <option key={v} value={v}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <Input
                  label="Monthly rent (UGX)"
                  name="rent"
                  type="number"
                  min={1}
                  step={1}
                  value={editing?.body.rent}
                />
              </>
            )}
            {kind === 'tenants' && (
              <>
                <Input label="Tenant name" name="name" value={editing?.body.name} />
                <Input label="Telephone" name="phone" type="tel" value={editing?.body.phone} />
                <label>
                  Available room
                  <select name="unit_id" defaultValue={editing?.body.unit_id || ''} required>
                    <option value="">Choose room</option>
                    {p.units
                      .filter(
                        (u: any) =>
                          !u.unavailable &&
                          !u.archived &&
                          !p.properties.find((r: any) => r.id === u.property_id)?.deleted_at &&
                          !p.properties.find((r: any) => r.id === u.property_id)?.archived &&
                          !active.some((t: any) => t.unit_id === u.id),
                      )
                      .map((u: any) => (
                        <option key={u.id} value={u.id}>
                          {p.properties.find((r: any) => r.id === u.property_id)?.name} · {u.number}
                        </option>
                      ))}
                  </select>
                </label>
                <Input
                  label="Move-in date"
                  name="start_date"
                  type="date"
                  max={day()}
                  value={editing?.body.start_date || day()}
                />
              </>
            )}
            {['rent', 'deposit'].includes(kind) && (
              <>
                <label>
                  Tenant and room
                  <select
                    name="tenancy_id"
                    defaultValue={editing?.body.tenancy_id || ''}
                    required
                    onChange={(e) => setRentalChoice(e.target.value)}
                  >
                    <option value="">Choose tenant</option>
                    {active
                      .filter((t: any) => t.start_date <= day())
                      .map((t: any) => (
                        <option key={t.id} value={t.id}>
                          {label(t.id)} · UGX{' '}
                          {Number(t.current_rent ?? t.rent).toLocaleString('en-UG')} monthly
                        </option>
                      ))}
                  </select>
                </label>
                {kind === 'rent' && rentalChoice && (
                  <p className="muted">
                    Last saved coverage end:{' '}
                    {data.rent_contexts[resolve(rentalChoice)]?.previous_period_end ||
                      'No earlier rent receipt'}
                    . Next period starts from{' '}
                    {data.rent_contexts[resolve(rentalChoice)]?.suggested_period_start ||
                      p.tenancies.find((t: any) => t.id === resolve(rentalChoice))?.start_date}
                    . Waiting entries may extend this period. Final dates and balances are
                    calculated during sync.
                  </p>
                )}
                <Input
                  label="Amount already received / recorded (UGX)"
                  name="amount"
                  type="number"
                  min={1}
                  step={1}
                  max={1e12}
                  value={editing?.body.amount}
                />
                <Input
                  label={kind === 'rent' ? 'Payment date' : 'Deposit entry date'}
                  name={kind === 'rent' ? 'payment_date' : 'event_date'}
                  type="date"
                  max={day()}
                  value={editing?.body.payment_date || editing?.body.event_date || day()}
                />
                {kind === 'deposit' && (
                  <label>
                    Deposit entry type
                    <select name="kind" defaultValue={editing?.body.kind || 'received'}>
                      <option value="received">Deposit received</option>
                      <option value="refund">Refund already made</option>
                      <option value="deduction">Agreed deduction</option>
                    </select>
                  </label>
                )}
                <Input
                  label="Notes / reason"
                  name="notes"
                  required={kind === 'deposit'}
                  value={editing?.body.notes}
                />
              </>
            )}
            {editing && (
              <label className="check-field">
                <input name="reviewed" type="checkbox" required />I have checked the latest details
                and this entry.
              </label>
            )}
            <button className="primary" disabled={busy || !available}>
              {editing ? 'Save reviewed entry' : 'Save offline entry'}
            </button>
            {editing && (
              <button className="secondary" type="button" onClick={() => setEditing(null)}>
                Cancel review
              </button>
            )}
          </form>
          <h3>Waiting to sync</h3>
          {!data.queue.length && <p>No pending entries.</p>}
          {data.queue.map((entry: any) => (
            <article className="offline-queue-entry" key={entry.id}>
              <strong>
                {entry.kind === 'rent' || entry.kind === 'deposit'
                  ? label(entry.body.tenancy_id)
                  : entry.body.name || entry.body.number}{' '}
                · {recordNames[entry.kind] || 'Entry'}
              </strong>
              <p>
                {entry.body.amount
                  ? `UGX ${Number(entry.body.amount).toLocaleString('en-UG')} · `
                  : ''}
                {entry.body.payment_date || entry.body.event_date || entry.body.start_date}
              </p>
              <p className={entry.error ? 'error' : 'muted'}>
                {entry.error || 'Saved on this device; not yet synced.'}
              </p>
              {entry.rejected && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void task(async () => {
                      await refresh(vault);
                      setKind(entry.kind);
                      setEditing(entry);
                      setRentalChoice(entry.body.tenancy_id || '');
                      setNotice('Latest online details loaded. Review the entry before retrying.');
                    })
                  }
                >
                  Review with latest details
                </button>
              )}
              {(!entry.sent || entry.rejected) && (
                <button className="link" disabled={busy} onClick={() => setDiscard(entry)}>
                  Discard unsynced entry
                </button>
              )}
            </article>
          ))}
          {discard && (
            <form
              className="business-form"
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => {
                  const current = data.queue.find((c) => c.id === discard.id);
                  if (!current || (current.sent && !current.rejected))
                    throw Error(
                      'This entry needs its sync status checked before it can be discarded.',
                    );
                  if (
                    data.queue.some(
                      (c) =>
                        c.id !== discard.id &&
                        (c.expected?.after === discard.id ||
                          JSON.stringify(c.body).includes(discard.id)),
                    )
                  )
                    throw Error(
                      'This entry is used by a later offline entry. Remove dependent entries first.',
                    );
                  data.queue = data.queue.filter((c) => c.id !== discard.id);
                  if (editing?.id === discard.id) setEditing(null);
                  await persist(vault);
                  setDiscard(null);
                  setNotice('Unsynced entry discarded.');
                });
              }}
            >
              <p>
                Discard this unsynced {discard.kind} entry? Check your cash notes before removing
                it.
              </p>
              <label className="check-field">
                <input type="checkbox" required />I confirm removal from this device.
              </label>
              <button className="secondary" disabled={busy}>
                Confirm discard
              </button>
              <button type="button" className="link" onClick={() => setDiscard(null)}>
                Cancel
              </button>
            </form>
          )}
          <details>
            <summary>Last saved rent history</summary>
            <p className="muted">
              Online snapshot from {data.captured_at.slice(0, 10)}. Pending offline entries are
              listed separately above.
            </p>
            {p.payments.map((r: any) => (
              <p key={r.id}>
                {r.receipt_number} · {label(r.tenancy_id)} · UGX{' '}
                {Number(r.amount).toLocaleString('en-UG')} · {r.payment_date}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
