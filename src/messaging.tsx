import React, { useEffect, useRef, useState } from 'react';
import { smsSegments } from '../shared/sms-segments.mjs';
type Row = Record<string, any>;
async function request(path = '', body?: Row) {
  const r = await fetch(
    '/api/messaging' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Unable to load messages');
  return data;
}
export function CustomMessaging({
  available,
  onUpdated,
}: {
  available: number;
  onUpdated: () => Promise<any>;
}) {
  const [data, setData] = useState<Row | null>(null),
    [message, setMessage] = useState(''),
    [mode, setMode] = useState('selected'),
    [selected, setSelected] = useState<string[]>([]),
    [building, setBuilding] = useState(''),
    [room, setRoom] = useState(''),
    [query, setQuery] = useState(''),
    [optouts, setOptouts] = useState<string[]>([]),
    [automatic, setAutomatic] = useState(false),
    [permission, setPermission] = useState(false),
    [review, setReview] = useState(false),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const key = useRef(crypto.randomUUID());
  async function load() {
    const next = await request();
    setData(next);
    setAutomatic(!!next.settings.automatic);
    setOptouts(next.recipients.filter((t: Row) => t.opted_out).map((t: Row) => t.id));
  }
  async function run(work: () => Promise<any>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(load);
  }, []);
  useEffect(() => {
    setReview(false);
    setConfirm(false);
    key.current = crypto.randomUUID();
  }, [message, mode, building, selected.join(','), optouts.join(',')]);
  useEffect(() => {
    if (
      !data?.batches.some((b: Row) =>
        b.items.some((i: Row) => ['queued', 'sending'].includes(i.status)),
      )
    )
      return;
    const timer = setInterval(() => {
      void load()
        .then(onUpdated)
        .catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [data]);
  if (!data) return <p className="muted">{error || 'Loading messaging…'}</p>;
  const tenants: Row[] = data.recipients,
    assignments: Row[] = tenants.flatMap((t) => t.assignments),
    buildings: Row[] = [...new Map(assignments.map((a) => [a.property_id, a])).values()],
    rooms: Row[] = [
      ...new Map(
        assignments
          .filter((a) => !building || a.property_id === building)
          .map((a) => [a.unit_id, a]),
      ).values(),
    ];
  const normalizedPhone = (t: Row) => String(t.phone).replace(/[ ()-]/g, '').replace(/^0/, '+256');
  const blockedPhones = new Set(tenants.filter((t) => optouts.includes(t.id)).map(normalizedPhone));
  const eligible = tenants.filter((t) => t.valid_phone && !blockedPhones.has(normalizedPhone(t)));
  const recipients = eligible.filter(
    (t) =>
      mode === 'all' ||
      (mode === 'building' && t.assignments.some((a: Row) => a.property_id === building)) ||
      (mode === 'selected' && selected.includes(t.id)),
  );
  const count = new Set(recipients.map(normalizedPhone)).size;
  const shown = tenants.filter(
    (t) =>
      (!query || t.name.toLowerCase().includes(query.toLowerCase())) &&
      (!building || t.assignments.some((a: Row) => a.property_id === building)) &&
      (!room || t.assignments.some((a: Row) => a.unit_id === room)),
  );
  const segments = message.trim() ? smsSegments(message.trim()) : 0,
    required = segments * count;
  return (
    <div>
      <div className="panel-heading">
        <h3>Custom SMS</h3>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await load();
              await onUpdated();
            })
          }
        >
          Refresh messages
        </button>
      </div>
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
      <form
        className="business-form"
        onSubmit={(e) => {
          e.preventDefault();
          setReview(true);
        }}
      >
        <label>
          Message
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={1600}
            rows={4}
            required
            placeholder="Write your message to tenants"
          />
        </label>
        <label>
          Recipients
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="selected">Selected tenants</option>
            <option value="all">All eligible active tenants</option>
            <option value="building">Tenants by building</option>
          </select>
        </label>
        {mode !== 'all' && (
          <>
            <label>
              Building
              <select
                value={building}
                onChange={(e) => {
                  setBuilding(e.target.value);
                  setRoom('');
                }}
                required={mode === 'building'}
              >
                <option value="">
                  {mode === 'building' ? 'Choose building' : 'All buildings'}
                </option>
                {buildings.map((b) => (
                  <option key={b.property_id} value={b.property_id}>
                    {b.building}
                  </option>
                ))}
              </select>
            </label>
            {mode === 'selected' && (
              <>
                <label>
                  Room / unit
                  <select value={room} onChange={(e) => setRoom(e.target.value)}>
                    <option value="">All rooms</option>
                    {rooms.map((r) => (
                      <option key={r.unit_id} value={r.unit_id}>
                        {r.building} · {r.number}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Search tenants
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name"
                  />
                </label>
                <div className="entity-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setSelected([
                        ...new Set([
                          ...selected,
                          ...shown
                            .filter((t) => t.valid_phone && !optouts.includes(t.id))
                            .map((t) => t.id),
                        ]),
                      ])
                    }
                  >
                    Select all shown
                  </button>
                  <button type="button" className="secondary" onClick={() => setSelected([])}>
                    Clear selection
                  </button>
                </div>
                <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                  {shown.map((t) => (
                    <label className="check-field" key={t.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(t.id)}
                        disabled={!t.valid_phone || optouts.includes(t.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, t.id]
                              : selected.filter((id) => id !== t.id),
                          )
                        }
                      />
                      <span>
                        {t.name}
                        <small className="subtext">
                          {t.assignments
                            .map((a: Row) => a.building + ' · ' + a.number)
                            .join(', ') || 'No current room'}
                          {!t.valid_phone
                            ? ' · Invalid phone'
                            : optouts.includes(t.id)
                              ? ' · SMS opted out'
                              : ''}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        <p className="muted">
          {message.length} characters · {segments} segment(s) per recipient · {count} unique
          recipients · <strong>{required} credits required</strong> · {available} available
        </p>
        {required > available && (
          <p className="error">
            Insufficient SMS credits. Choose a top-up package below; purchases require connected and
            verified payments.
          </p>
        )}
        <label className="check-field">
          <input
            type="checkbox"
            checked={permission}
            onChange={(e) => setPermission(e.target.checked)}
            required
          />{' '}
          I have permission to send this message to the chosen tenants. Opted-out tenants are
          excluded.
        </label>
        <button
          className="primary"
          disabled={busy || !count || !message.trim() || required > available}
        >
          Review message
        </button>
      </form>
      {review && (
        <div className="notice">
          <h3>Confirm SMS broadcast</h3>
          <p style={{ whiteSpace: 'pre-wrap' }}>{message.trim()}</p>
          <p>
            {count} recipients · {required} SMS credits. Messages are queued and may incur provider
            charges. Confirm the text and recipients before sending.
          </p>
          <label className="check-field">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />{' '}
            I confirm this message and recipient selection.
          </label>
          <button
            className="primary"
            disabled={busy || !confirm || !permission || required > available}
            onClick={() =>
              void run(async () => {
                await request('/batches', {
                  message: message.trim(),
                  mode: 'selected',
                  tenant_ids: recipients.map((t) => t.id),
                  building_id: null,
                  request_key: key.current,
                  confirm: true,
                  consent: true,
                });
                setNotice(
                  'Message queued. Credit reservations and individual outcomes appear in history.',
                );
                setReview(false);
                await load();
                await onUpdated();
              })
            }
          >
            Send custom SMS
          </button>
        </div>
      )}
      <details style={{ marginTop: 20 }}>
        <summary>Automatic reminders & SMS opt-outs</summary>
        <p>
          Automatic rent reminders run at 8:00 am Uganda time on eligible reminder dates. Missed
          reminders are not sent late. Lifetime reminders use purchased credits; Plus and Pro use
          their included balance first.
        </p>
        <label className="check-field">
          <input
            type="checkbox"
            checked={automatic}
            onChange={(e) => setAutomatic(e.target.checked)}
          />{' '}
          Enable automatic rent reminders
        </label>
        <p className="muted">
          Confirm tenant messaging permission above before enabling reminders. Keep phone numbers
          and opt-outs current.
        </p>
        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
          {tenants.map((t) => (
            <label className="check-field" key={t.id}>
              <input
                type="checkbox"
                checked={optouts.includes(t.id)}
                onChange={(e) =>
                  setOptouts(
                    e.target.checked ? [...optouts, t.id] : optouts.filter((id) => id !== t.id),
                  )
                }
              />
              Do not send SMS to {t.name}
            </label>
          ))}
        </div>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await request('/settings', {
                automatic,
                consent: automatic && (permission || !!data.settings.consent),
                optout_ids: optouts,
              });
              setNotice('Reminder schedule and SMS opt-outs saved.');
              await load();
            })
          }
        >
          Save messaging settings
        </button>
        {data.automation.map((a: Row) => (
          <p key={a.day}>
            {a.day}: {a.status.replaceAll('_', ' ')}
          </p>
        ))}
      </details>
      <h3>Message history</h3>
      {!data.batches.length ? (
        <p className="muted">No custom messages queued yet.</p>
      ) : (
        data.batches.map((b: Row) => (
          <details key={b.id}>
            <summary>
              {b.created_at.slice(0, 10)} · {b.items.length} recipients · {b.body.slice(0, 70)}
            </summary>
            <p style={{ whiteSpace: 'pre-wrap' }}>{b.body}</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Phone</th>
                    <th>Credits</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {b.items.map((i: Row) => (
                    <tr key={i.id}>
                      <td>{i.recipient}</td>
                      <td>{i.status === 'failed' ? 'Released' : i.credits}</td>
                      <td>
                        {i.delivery_status === 'sent' ? 'Accepted by provider' : i.delivery_status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))
      )}
    </div>
  );
}
