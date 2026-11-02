import { randomUUID } from 'node:crypto';
import { date, money, text, today, hash, addMonths } from './ledger.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
export function csvRows(input) {
  if (typeof input !== 'string' || input.length > 500000)
    throw fail('Use a CSV file smaller than 500 KB');
  const rows = [];
  let row = [],
    field = '',
    quoted = false,
    ended = false;
  input = input.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          ended = true;
        }
      } else field += c;
    } else if (c === '"') {
      if (field || ended) throw fail('Invalid CSV quotes');
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      ended = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      field = '';
      ended = false;
    } else {
      if (ended && c.trim()) throw fail('Invalid CSV text after quotes');
      if (!ended) field += c;
    }
  }
  if (quoted) throw fail('CSV has an unclosed quoted field');
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  if (rows.length < 2 || rows.length > 501)
    throw fail('Import between 1 and 500 tenants at a time');
  return rows;
}
export class BusinessRecords {
  constructor(ledger) {
    this.db = ledger;
  }
  depositBalance(owner, id) {
    this.db.owned('tenancies', id, owner);
    return this.db.one(
      "SELECT COALESCE(SUM(CASE WHEN kind IN ('received','opening') THEN amount ELSE -amount END),0) held FROM deposit_events WHERE owner_id=? AND tenancy_id=?",
      owner,
      id,
    ).held;
  }
  deposits(owner) {
    return this.db
      .all(
        'SELECT n.id tenancy_id,t.name tenant_name,u.number unit,p.name property FROM tenancies n JOIN tenants t ON t.id=n.tenant_id JOIN units u ON u.id=n.unit_id JOIN properties p ON p.id=u.property_id WHERE n.owner_id=? ORDER BY t.name,u.number',
        owner,
      )
      .map((t) => ({
        ...t,
        held: this.depositBalance(owner, t.tenancy_id),
        events: this.db.all(
          'SELECT id,kind,amount,event_date,notes,created_at FROM deposit_events WHERE owner_id=? AND tenancy_id=? ORDER BY created_at DESC,id',
          owner,
          t.tenancy_id,
        ),
      }));
  }
  recordDeposit(owner, body, internal = false) {
    const t = this.db.owned('tenancies', body.tenancy_id, owner),
      kind = body.kind;
    if (!['received', 'deduction', 'refund', ...(internal ? ['opening'] : [])].includes(kind))
      throw fail('Choose received, deduction or refund');
    const amount = money(Number(body.amount)),
      day = date(body.event_date),
      notes = text(body.notes, 'Deposit reason', 1000),
      key = text(body.request_key, 'Request key', 100),
      fingerprint = hash(JSON.stringify({ tenancy_id: t.id, kind, amount, day, notes }));
    if (day > today() || day < t.start_date)
      throw fail('Deposit date must be between move-in and today');
    return this.db.transaction(() => {
      const old = this.db.one(
        'SELECT id,payload_hash FROM deposit_events WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (old) {
        if (old.payload_hash !== fingerprint)
          throw fail('Request key was used for different details', 409);
        return { id: old.id, held: this.depositBalance(owner, t.id), replayed: true };
      }
      if (['refund', 'deduction'].includes(kind) && amount > this.depositBalance(owner, t.id))
        throw fail('The amount exceeds the deposit currently held');
      const id = randomUUID();
      this.db.run(
        'INSERT INTO deposit_events VALUES(?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        t.id,
        kind,
        amount,
        day,
        notes,
        key,
        fingerprint,
        new Date().toISOString(),
      );
      this.db.audit(owner, 'deposit.' + kind, id, { tenancy_id: t.id, amount });
      return { id, held: this.depositBalance(owner, t.id) };
    });
  }
  normalizeImport(owner, csv) {
    const [headers, ...rows] = csvRows(csv),
      allowed = [
        'property',
        'unit',
        'tenant_name',
        'phone',
        'move_in',
        'track_from',
        'opening_arrears',
        'deposit_held',
      ];
    if (headers.length !== allowed.length || headers.some((h, i) => h.trim() !== allowed[i]))
      throw fail('Use the provided CSV template columns in their original order');
    const used = new Set();
    return rows.map((values, index) => {
      try {
        if (values.length !== allowed.length)
          throw fail('Column count does not match the template');
        const r = Object.fromEntries(allowed.map((k, i) => [k, values[i].trim()]));
        const properties = this.db.all(
          'SELECT id FROM properties WHERE owner_id=? AND lower(name)=lower(?) AND archived=0',
          owner,
          r.property,
        );
        if (properties.length !== 1)
          throw fail('Property name must match exactly one of your active properties');
        const unit = this.db.one(
          'SELECT * FROM units WHERE owner_id=? AND property_id=? AND number=? COLLATE NOCASE',
          owner,
          properties[0].id,
          r.unit,
        );
        if (!unit || unit.unavailable) throw fail('Room/unit not found or unavailable');
        if (used.has(unit.id)) throw fail('This room appears more than once in the file');
        used.add(unit.id);
        const start = date(r.move_in),
          track = date(r.track_from);
        if (start > today() || track < start)
          throw fail('Move-in must not be future; tracking start must be on or after move-in');
        const arrears = Number(r.opening_arrears || 0),
          deposit = Number(r.deposit_held || 0);
        for (const n of [arrears, deposit])
          if (!Number.isSafeInteger(n) || n < 0 || n > 1e12)
            throw fail('Opening amounts must be non-negative whole UGX');
        if (arrears && start === track)
          throw fail('Opening arrears must cover a period before the new tracking start');
        if (
          this.db.one(
            "SELECT id FROM tenancies WHERE owner_id=? AND unit_id=? AND COALESCE(end_date,'9999-12-31')>?",
            owner,
            unit.id,
            start,
          )
        )
          throw fail('Room has an overlapping assignment');
        let regular = 0;
        for (let i = 0; i < 1300 && addMonths(track, i) <= today(); i++) regular += unit.rent;
        return {
          row: index + 2,
          property: r.property,
          unit: r.unit,
          unit_id: unit.id,
          tenant_name: text(r.tenant_name, 'Tenant name'),
          phone: text(r.phone, 'Phone', 30),
          move_in: start,
          track_from: track,
          opening_arrears: arrears,
          deposit_held: deposit,
          rent: unit.rent,
          rent_since_tracking_start: regular,
        };
      } catch (e) {
        throw fail(`CSV row ${index + 2}: ${e.message}`);
      }
    });
  }
  previewImport(owner, body) {
    const rows = this.normalizeImport(owner, body.csv),
      id = randomUUID();
    this.db.run('DELETE FROM tenant_imports WHERE expires_at<? AND result IS NULL', Date.now());
    this.db.run(
      'INSERT INTO tenant_imports VALUES(?,?,?,?,?,NULL)',
      id,
      owner,
      body.csv,
      hash(JSON.stringify(rows)),
      Date.now() + 3600000,
    );
    return {
      id,
      rows,
      totals: {
        tenants: rows.length,
        opening_arrears: rows.reduce((s, r) => s + r.opening_arrears, 0),
        deposit_held: rows.reduce((s, r) => s + r.deposit_held, 0),
        rent_since_tracking_start: rows.reduce((s, r) => s + r.rent_since_tracking_start, 0),
      },
    };
  }
  commitImport(owner, body) {
    if (body.confirm !== true) throw fail('Confirm the import preview before saving');
    return this.db.transaction(() => {
      const saved = this.db.one(
        'SELECT * FROM tenant_imports WHERE id=? AND owner_id=?',
        body.id,
        owner,
      );
      if (!saved) throw fail('Import preview not found', 404);
      if (saved.result) return { ...JSON.parse(saved.result), replayed: true };
      if (saved.expires_at < Date.now())
        throw fail('Import preview expired; preview the file again');
      const rows = this.normalizeImport(owner, saved.payload),
        ids = [];
      if (hash(JSON.stringify(rows)) !== saved.payload_hash)
        throw fail(
          'Unit details or rent changed after the preview. Preview the file again before importing.',
          409,
        );
      for (const row of rows) {
        const tenant = this.db.create(owner, 'tenants', {
          name: row.tenant_name,
          phone: row.phone,
        });
        const tenancy = this.db.create(owner, 'tenancies', {
          tenant_id: tenant.id,
          unit_id: row.unit_id,
          start_date: row.move_in,
          billing_start: row.track_from,
          rent: row.rent,
          frequency: 1,
        });
        const charge = row.opening_arrears ? 'opening_' + randomUUID() : null;
        if (charge)
          this.db.run(
            'INSERT INTO charges VALUES(?,?,?,?,?,?,?)',
            charge,
            owner,
            tenancy.id,
            row.move_in,
            row.track_from,
            row.track_from,
            row.opening_arrears,
          );
        this.db.run(
          'INSERT INTO opening_balances VALUES(?,?,?,?,?,?)',
          tenancy.id,
          owner,
          row.track_from,
          row.opening_arrears,
          charge,
          new Date().toISOString(),
        );
        if (row.deposit_held)
          this.recordDeposit(
            owner,
            {
              tenancy_id: tenancy.id,
              kind: 'opening',
              amount: row.deposit_held,
              event_date: today(),
              notes: 'Deposit held before joining Nyumba; imported opening balance',
              request_key: 'import-' + saved.id + '-' + row.row,
            },
            true,
          );
        ids.push({ tenant_id: tenant.id, tenancy_id: tenancy.id });
      }
      const result = { ok: true, imported: ids.length, records: ids };
      this.db.run(
        "UPDATE tenant_imports SET result=?,payload='' WHERE id=?",
        JSON.stringify(result),
        saved.id,
      );
      this.db.audit(owner, 'tenant.import', saved.id, { count: ids.length });
      return result;
    });
  }
  openingBalances(owner) {
    return this.db
      .all(
        'SELECT o.*,t.name tenant_name,u.number unit FROM opening_balances o JOIN tenancies n ON n.id=o.tenancy_id JOIN tenants t ON t.id=n.tenant_id JOIN units u ON u.id=n.unit_id WHERE o.owner_id=?',
        owner,
      )
      .map((o) => ({
        ...o,
        balance: o.charge_id
          ? this.db.openCharges(owner, o.tenancy_id).find((c) => c.id === o.charge_id)?.balance || 0
          : 0,
      }));
  }
  settleOpening(owner, body) {
    const row = this.db.one(
      'SELECT * FROM opening_balances WHERE tenancy_id=? AND owner_id=?',
      body.tenancy_id,
      owner,
    );
    if (!row?.charge_id) throw fail('No opening arrears for this assignment');
    const existing = this.db.one(
      'SELECT r.id FROM receipts r JOIN payments p ON p.id=r.payment_id WHERE p.owner_id=? AND p.request_key=?',
      owner,
      body.request_key,
    );
    if (
      !existing &&
      Number(body.amount) >
        this.openingBalances(owner).find((o) => o.tenancy_id === body.tenancy_id).balance
    )
      throw fail('Amount exceeds opening arrears; record new rent separately');
    return this.db.pay(owner, {
      tenancy_id: body.tenancy_id,
      amount: Number(body.amount),
      payment_date: body.payment_date,
      request_key: body.request_key,
      charge_ids: [row.charge_id],
      notes: 'Opening arrears settlement; cash already received outside Nyumba',
    });
  }
}
