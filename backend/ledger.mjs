import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { assertUnitCapacity, planAccess } from './plan-policy.mjs';

export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export function text(value, label, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${label} is required (maximum ${max} characters)`);
  }
  return value.trim();
}
export function unitNumbers(body) {
  const count =
    body.unit_count === undefined || body.unit_count === '' ? null : Number(body.unit_count);
  let start, end, padding, prefix;
  if (body.unit_from || body.unit_to) {
    const parse = (value) => /^([A-Za-z _-]{0,20})(\d{1,8})$/.exec(String(value || '').trim());
    const first = parse(body.unit_from),
      last = parse(body.unit_to);
    if (!first || !last || first[1] !== last[1] || first[2].length !== last[2].length)
      throw new Error('Use matching numbered references, for example S001 to S010.');
    prefix = first[1];
    start = Number(first[2]);
    end = Number(last[2]);
    padding = first[2].length;
    if (count !== null && count !== end - start + 1)
      throw new Error(
        'Number of units must match the numbering range. S001 to S010 contains 10 units.',
      );
  } else {
    start = Number(body.unit_start ?? 1);
    padding = Number(body.unit_padding ?? 3);
    prefix = String(body.unit_prefix || '');
    end = start + count - 1;
  }
  const total = end - start + 1;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(end) ||
    !Number.isInteger(total) ||
    total < 1 ||
    total > 1000 ||
    !Number.isInteger(padding) ||
    padding < 1 ||
    padding > 8 ||
    prefix.length > 20 ||
    (count !== null && (!Number.isInteger(count) || count < 1 || count > 1000))
  )
    throw new Error('Enter a valid range of 1 to 1000 numbered units.');
  return Array.from({ length: total }, (_, i) => prefix + String(start + i).padStart(padding, '0'));
}
export function money(value) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 1_000_000_000_000) {
    throw new Error('Enter a positive whole UGX amount up to 1 trillion');
  }
  return value;
}
export function date(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value < '2000-01-01' ||
    value > '2100-12-31'
  ) {
    throw new Error('Enter a valid date between 2000 and 2100');
  }
  return value;
}

// Derive every period from the original anchor, so February never changes March's day.
export function addMonths(anchor, count) {
  const [year, month, day] = anchor.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + count, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}

export function inWords(n) {
  if (n === 0) return 'Zero';
  const small = [
    '',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
    'thirteen',
    'fourteen',
    'fifteen',
    'sixteen',
    'seventeen',
    'eighteen',
    'nineteen',
  ];
  const tens = [
    '',
    '',
    'twenty',
    'thirty',
    'forty',
    'fifty',
    'sixty',
    'seventy',
    'eighty',
    'ninety',
  ];
  const part = (value) => {
    if (value < 20) return small[value];
    if (value < 100)
      return tens[Math.floor(value / 10)] + (value % 10 ? ` ${small[value % 10]}` : '');
    return `${small[Math.floor(value / 100)]} hundred${value % 100 ? ` ${part(value % 100)}` : ''}`;
  };
  const result = [];
  for (const [size, name] of [
    [1e12, 'trillion'],
    [1e9, 'billion'],
    [1e6, 'million'],
    [1e3, 'thousand'],
    [1, ''],
  ]) {
    const count = Math.floor(n / size);
    if (count) result.push(`${part(count)} ${name}`.trim());
    n %= size;
  }
  return result.join(' ').replace(/^./, (c) => c.toUpperCase());
}

export class Ledger {
  constructor(path = ':memory:') {
    const options = typeof path === 'object' ? path : {};
    this.schemas = options.schemas || {};
    this.db = options.db || new DatabaseSync(path);
    this.db.exec(
      this.schemas.main || readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'),
    );
    for (const [table, column, definition] of [
      ['properties', 'single_rent', 'INTEGER'],
      ['properties', 'double_rent', 'INTEGER'],
      ['properties', 'house_rent', 'INTEGER'],
      ['properties', 'commercial_rent', 'INTEGER'],
      ['properties', 'deleted_at', 'TEXT'],
      ['tenancies', 'cancelled_at', 'TEXT'],
      ['units', 'unit_type', "TEXT NOT NULL DEFAULT 'single'"],
      ['units', 'archived', 'INTEGER NOT NULL DEFAULT 0'],
      ['billing_checkouts', 'details', "TEXT NOT NULL DEFAULT '{}'"],
    ]) {
      if (!this.all(`PRAGMA table_info(${table})`).some((c) => c.name === column))
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    this.db.exec(`DROP TRIGGER IF EXISTS tenancy_conflict;
      CREATE TRIGGER tenancy_conflict BEFORE INSERT ON tenancies BEGIN
      SELECT CASE WHEN EXISTS (SELECT 1 FROM tenancies t WHERE t.unit_id=NEW.unit_id AND t.cancelled_at IS NULL
      AND t.start_date<COALESCE(NEW.end_date,'9999-12-31') AND NEW.start_date<COALESCE(t.end_date,'9999-12-31'))
      THEN RAISE(ABORT,'This unit already has an overlapping tenancy') END; END;`);
    this.db.exec(`DROP TRIGGER IF EXISTS tenancy_update_conflict;
      CREATE TRIGGER tenancy_update_conflict BEFORE UPDATE ON tenancies WHEN NEW.cancelled_at IS NULL BEGIN
      SELECT CASE WHEN EXISTS (SELECT 1 FROM tenancies t WHERE t.id<>NEW.id AND t.unit_id=NEW.unit_id AND t.cancelled_at IS NULL
      AND t.start_date<COALESCE(NEW.end_date,'9999-12-31') AND NEW.start_date<COALESCE(t.end_date,'9999-12-31'))
      THEN RAISE(ABORT,'This unit already has an overlapping tenancy') END; END;`);
    // Keep historical numbers untouched; new receipts share a short, collision-free sequence.
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS receipt_sequence (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL); INSERT OR IGNORE INTO receipt_sequence VALUES(1,0)',
    );
  }
  all(sql, ...args) {
    return this.db.prepare(sql).all(...args);
  }
  one(sql, ...args) {
    return this.db.prepare(sql).get(...args);
  }
  run(sql, ...args) {
    return this.db.prepare(sql).run(...args);
  }
  transaction(fn) {
    if (this.transactionDepth) return fn();
    if (this.db.transactionSync) {
      return this.db.transactionSync(() => {
        this.transactionDepth = 1;
        try {
          return fn();
        } finally {
          this.transactionDepth = 0;
        }
      });
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.transactionDepth = 1;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      this.transactionDepth = 0;
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      this.transactionDepth = 0;
      throw err;
    }
  }
  audit(owner, action, entity, details = {}) {
    this.run(
      'INSERT INTO audit_log VALUES (?,?,?,?,?,?)',
      randomUUID(),
      owner,
      action,
      entity,
      JSON.stringify(details),
      new Date().toISOString(),
    );
  }
  owned(table, id, owner) {
    if (!['properties', 'units', 'tenants', 'tenancies', 'payments', 'receipts'].includes(table))
      throw new Error('Invalid entity');
    const row = this.one(`SELECT * FROM ${table} WHERE id=? AND owner_id=?`, id, owner);
    if (!row) throw Object.assign(new Error('Record not found'), { status: 404 });
    return row;
  }
  create(owner, kind, body) {
    const id = randomUUID();
    let createdTenancyId;
    return this.transaction(() => {
      if (kind === 'properties') {
        this.run(
          'INSERT INTO properties(id,owner_id,name,address,district,type) VALUES (?,?,?,?,?,?)',
          id,
          owner,
          text(body.name, 'Property name'),
          text(body.address, 'Address'),
          text(body.district, 'District'),
          text(body.type || 'Residential', 'Type'),
        );
        if (body.single_rent)
          this.run(
            'UPDATE properties SET single_rent=?,double_rent=? WHERE id=?',
            money(Number(body.single_rent)),
            body.double_rent ? money(Number(body.double_rent)) : null,
            id,
          );
        if (body.commercial_rent)
          this.run(
            'UPDATE properties SET commercial_rent=? WHERE id=? AND owner_id=?',
            money(Number(body.commercial_rent)),
            id,
            owner,
          );
        if (body.house_rent)
          this.run(
            'UPDATE properties SET house_rent=? WHERE id=?',
            money(Number(body.house_rent)),
            id,
          );
        if (body.unit_count !== undefined || body.unit_from || body.unit_to) {
          if (body.type === 'Commercial' && !body.commercial_rent)
            throw new Error('Enter the commercial house monthly rent.');
          if (body.type === 'Family house' && !body.house_rent)
            throw new Error('Enter the full family house monthly rent.');
          if (!['Family house', 'Commercial'].includes(body.type) && !body.single_rent)
            throw new Error('Enter the single room monthly rent for the initial numbered units.');
          for (const number of unitNumbers(body))
            this.create(owner, 'units', {
              property_id: id,
              number,
              rent: Number(
                body.type === 'Commercial'
                  ? body.commercial_rent
                  : body.type === 'Family house'
                    ? body.house_rent
                    : body.single_rent,
              ),
              unit_type:
                body.type === 'Commercial'
                  ? 'commercial'
                  : body.type === 'Family house'
                    ? 'house'
                    : 'single',
            });
        }
      } else if (kind === 'units') {
        const property = this.owned('properties', body.property_id, owner);
        if (property.deleted_at) throw new Error('Property has been deleted');
        assertUnitCapacity(this, owner);
        if (property.archived) throw new Error('Property is archived');
        this.run(
          'INSERT INTO units(id,owner_id,property_id,number,rent) VALUES (?,?,?,?,?)',
          id,
          owner,
          property.id,
          text(body.number, 'Unit number', 40),
          money(body.rent),
        );
        const roomType = body.unit_type || 'single';
        if (!['single', 'double', 'house', 'commercial'].includes(roomType))
          throw new Error('Select a single room, double room, family house or commercial house');
        this.run('UPDATE units SET unit_type=? WHERE id=?', roomType, id);
      } else if (kind === 'tenants') {
        this.run(
          'INSERT INTO tenants VALUES (?,?,?,?,?,?,?)',
          id,
          owner,
          text(body.name, 'Tenant name'),
          text(body.phone, 'Telephone', 30),
          String(body.emergency_name || '').slice(0, 200),
          String(body.emergency_phone || '').slice(0, 30),
          String(body.notes || '').slice(0, 1000),
        );
        if (body.unit_id) {
          const room = this.owned('units', body.unit_id, owner);
          createdTenancyId = this.create(owner, 'tenancies', {
            tenant_id: id,
            unit_id: room.id,
            start_date: date(body.start_date || today()),
            billing_start: date(body.start_date || today()),
            rent: body.rent === undefined || body.rent === '' ? room.rent : body.rent,
            frequency: 1,
          }).id;
        }
      } else if (kind === 'tenancies') {
        const unitIds = Array.isArray(body.unit_ids) && body.unit_ids.length
          ? [...new Set(body.unit_ids)]
          : [body.unit_id];
        this.owned('tenants', body.tenant_id, owner);
        if (![1, 3, 6, 12].includes(body.frequency))
          throw new Error('Select a supported rent frequency');
        const start = date(body.start_date);
        const billing = date(body.billing_start || start);
        const end = body.end_date ? date(body.end_date) : null;
        if (end && end <= start) throw new Error('Tenancy end date must be after move-in date');
        if (end && billing >= end) throw new Error('Billing must start before tenancy ends');
        const createdIds = [];
        for (const unitId of unitIds) {
          const unit = this.owned('units', unitId, owner);
          const property = this.owned('properties', unit.property_id, owner);
          if (unit.unavailable || unit.archived || property.archived || property.deleted_at)
            throw new Error('Unit is unavailable');

          // A previous tenant can be gone, archived, or have a personal-details-removed
          // lifecycle state. None of those states should keep a unit occupied. Repair the
          // stale assignment in the same transaction so the replacement is created immediately.
          const stale = this.one(
            `SELECT t.id, t.start_date, t.end_date
             FROM tenancies t
             LEFT JOIN tenants old_t ON old_t.id=t.tenant_id
             LEFT JOIN tenant_lifecycle old_l
               ON old_l.tenant_id=t.tenant_id AND old_l.owner_id=t.owner_id
             WHERE t.owner_id=? AND t.unit_id=? AND t.cancelled_at IS NULL
               AND (old_t.id IS NULL OR (old_l.state IS NOT NULL AND old_l.state<>'active'))
               AND t.start_date<COALESCE(?, '9999-12-31')
               AND ?<COALESCE(t.end_date,'9999-12-31')
             LIMIT 1`,
            owner,
            unit.id,
            end,
            start,
          );
          if (stale) {
            const repairDate = today();
            if (stale.start_date < repairDate) {
              this.run(
                'UPDATE tenancies SET end_date=? WHERE id=? AND owner_id=? AND cancelled_at IS NULL',
                repairDate,
                stale.id,
                owner,
              );
            } else {
              this.run(
                'UPDATE tenancies SET cancelled_at=? WHERE id=? AND owner_id=? AND cancelled_at IS NULL',
                repairDate,
                stale.id,
                owner,
              );
            }
          }

          const overlapping = this.one(
            `SELECT t.id FROM tenancies t
             WHERE t.owner_id=? AND t.unit_id=? AND t.cancelled_at IS NULL
               AND t.start_date<COALESCE(?, '9999-12-31')
               AND ?<COALESCE(t.end_date,'9999-12-31')
             LIMIT 1`,
            owner,
            unit.id,
            end,
            start,
          );
          if (overlapping) throw new Error('This unit already has an overlapping tenancy');

          const tenancyId = randomUUID();
          this.run(
            'INSERT INTO tenancies(id,owner_id,tenant_id,unit_id,start_date,end_date,billing_start,rent,frequency) VALUES (?,?,?,?,?,?,?,?,?)',
            tenancyId,
            owner,
            body.tenant_id,
            unit.id,
            start,
            end,
            billing,
            money(body.rent === undefined || body.rent === '' ? unit.rent : body.rent),
            body.frequency,
          );
          createdIds.push(tenancyId);
        }
        this.generate(owner, today());
        createdTenancyId = createdIds[0];
      } else throw new Error('Unsupported record type');
      this.audit(owner, `create.${kind}`, id);
      return { id, ...(createdTenancyId ? { tenancy_id: createdTenancyId } : {}) };
    });
  }
  openCharges(owner, tenancy) {
    this.owned('tenancies', tenancy, owner);
    return this.all(
      `SELECT c.*, EXISTS(SELECT 1 FROM opening_balances o WHERE o.charge_id=c.id) opening_balance, c.amount - COALESCE((SELECT SUM(a.amount)
      FROM allocations a JOIN payments p ON p.id=a.payment_id
      WHERE a.charge_id=c.id AND NOT EXISTS(SELECT 1 FROM reversals r WHERE r.payment_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id)),0) AS balance
      FROM charges c WHERE c.owner_id=? AND c.tenancy_id=?
      AND NOT EXISTS(SELECT 1 FROM charge_voids v WHERE v.charge_id=c.id)
      ORDER BY c.due_date,c.period_start,c.id`,
      owner,
      tenancy,
    );
  }
  credit(paymentId) {
    return (
      this.one(
        `SELECT p.amount - COALESCE((SELECT SUM(amount) FROM allocations WHERE payment_id=p.id),0) AS credit
      FROM payments p WHERE p.id=? AND NOT EXISTS(SELECT 1 FROM reversals r WHERE r.payment_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id)`,
        paymentId,
      )?.credit || 0
    );
  }
  rentAt(owner, tenancyId, start) {
    const t = this.owned('tenancies', tenancyId, owner);
    return (
      this.one(
        'SELECT rent FROM rent_rates WHERE owner_id=? AND tenancy_id=? AND effective_date<=? ORDER BY effective_date DESC LIMIT 1',
        owner,
        tenancyId,
        start,
      )?.rent || t.rent
    );
  }
  periodIndex(t, value) {
    date(value);
    const [y, m] = value.split('-').map(Number),
      [ay, am] = t.billing_start.split('-').map(Number);
    const offset = (y - ay) * 12 + m - am;
    if (offset < 0 || offset % t.frequency !== 0 || addMonths(t.billing_start, offset) !== value) {
      throw new Error(
        'Choose dates that match this room’s rent schedule. Select an outstanding period or use the suggested dates.',
      );
    }
    return offset / t.frequency;
  }
  selectedPeriods(owner, t, start, end) {
    if (t.cancelled_at) throw new Error('This room assignment was cancelled');
    if (end <= start) throw new Error('The period must end after it starts');
    const first = this.periodIndex(t, start),
      last = this.periodIndex(t, end);
    if (last <= first || last - first > 120)
      throw new Error('Select between 1 and 120 full rent periods');
    if (t.end_date && end > t.end_date)
      throw new Error('The paid-for period cannot extend beyond the rental end date');
    const periods = [];
    for (let index = first; index < last; index++) {
      const periodStart = addMonths(t.billing_start, index * t.frequency);
      periods.push({
        id: `charge_${hash(`${owner}:${t.id}:${periodStart}`)}`,
        owner_id: owner,
        tenancy_id: t.id,
        period_start: periodStart,
        period_end: addMonths(t.billing_start, (index + 1) * t.frequency),
        due_date: periodStart,
        amount: this.rentAt(owner, t.id, periodStart),
      });
    }
    return periods;
  }
  ensureCharges(owner, t, through) {
    if (t.cancelled_at) return 0;
    let created = 0;
    // Gaps are filled too; a future receipt does not hide intervening arrears.
    for (let index = 0; index < 1300; index++) {
      const start = addMonths(t.billing_start, index * t.frequency);
      if (start > through || (t.end_date && start >= t.end_date)) break;
      const end = addMonths(t.billing_start, (index + 1) * t.frequency);
      const result = this.run(
        'INSERT OR IGNORE INTO charges VALUES (?,?,?,?,?,?,?)',
        `charge_${hash(`${owner}:${t.id}:${start}`)}`,
        owner,
        t.id,
        start,
        end,
        start,
        this.rentAt(owner, t.id, start),
      );
      created += Number(result.changes);
    }
    return created;
  }
  applyCredits(owner, t) {
    for (const p of this.all(
      `SELECT * FROM payments p WHERE owner_id=? AND tenancy_id=?
      AND NOT EXISTS(SELECT 1 FROM reversals r WHERE r.payment_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id)
      ORDER BY payment_date,created_at,id`,
      owner,
      t.id,
    )) {
      let available = this.credit(p.id);
      if (!available) continue;
      for (const c of this.openCharges(owner, t.id)) {
        if (!available) break;
        const amount = Math.min(available, c.balance);
        if (amount > 0) {
          this.run('INSERT INTO allocations VALUES (?,?,?,?)', randomUUID(), p.id, c.id, amount);
          this.audit(owner, 'credit.allocate', p.id, { charge: c.id, amount });
          available -= amount;
        }
      }
    }
  }
  generate(owner, through) {
    date(through);
    if (through > today()) throw new Error('Scheduled billing cannot run beyond today');
    let count = 0,
      legacyCount = 0;
    const reconcile = !this.one(
      'SELECT owner_id FROM financial_reconciliations WHERE owner_id=?',
      owner,
    );
    for (const t of this.all('SELECT * FROM tenancies WHERE owner_id=?', owner)) {
      if (t.cancelled_at) continue;
      count += this.ensureCharges(owner, t, through);
      if (reconcile) {
        for (const r of this.all(
          `SELECT r.snapshot,r.payment_id FROM receipts r JOIN payments p ON p.id=r.payment_id
          WHERE r.owner_id=? AND p.tenancy_id=? AND NOT EXISTS(SELECT 1 FROM reversals v WHERE v.payment_id=p.id)
          AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id)`,
          owner,
          t.id,
        )) {
          const snapshot = JSON.parse(r.snapshot);
          if (snapshot.financial_version === 2 || !snapshot.period_start || !snapshot.period_end)
            continue;
          try {
            const periods = this.selectedPeriods(
              owner,
              t,
              snapshot.period_start,
              snapshot.period_end,
            );
            count += this.ensureCharges(owner, t, periods.at(-1).period_start);
            legacyCount++;
          } catch {
            this.run(
              'INSERT OR IGNORE INTO reconciliation_issues VALUES (?,?,?,?)',
              r.payment_id,
              owner,
              'Earlier receipt dates do not match this room’s rent schedule. Review and correct the record if necessary.',
              new Date().toISOString(),
            );
          }
        }
      }
      this.applyCredits(owner, t);
    }
    if (reconcile) {
      this.run(
        'INSERT INTO financial_reconciliations VALUES (?,?,?)',
        owner,
        new Date().toISOString(),
        JSON.stringify({ legacy_receipts: legacyCount, created: count }),
      );
      this.audit(owner, 'ledger.reconcile.v2', owner, {
        legacy_receipts: legacyCount,
        created: count,
      });
    }
    this.run(
      'INSERT INTO billing_state VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET through_date=excluded.through_date,refreshed_at=excluded.refreshed_at',
      owner,
      through,
      new Date().toISOString(),
    );
    this.reminders(owner, through);
    return { created: count };
  }
  reminders(owner, asOf = today()) {
    for (const c of this.all(
      `SELECT c.* FROM charges c WHERE c.owner_id=? AND c.due_date<=date(?, '+7 days')
      AND NOT EXISTS(SELECT 1 FROM charge_voids v WHERE v.charge_id=c.id)`,
      owner,
      asOf,
    )) {
      if (
        !this.openCharges(owner, c.tenancy_id).find((item) => item.id === c.id && item.balance > 0)
      )
        continue;
      for (const [kind, days] of [
        ['seven-days', 7],
        ['three-days', 3],
        ['one-day', 1],
        ['overdue', -1],
      ]) {
        const scheduled = new Date(c.due_date + 'T00:00:00Z');
        scheduled.setUTCDate(scheduled.getUTCDate() - days);
        const when = scheduled.toISOString().slice(0, 10);
        if (when <= asOf)
          this.run(
            'INSERT OR IGNORE INTO notifications VALUES (?,?,?,?,?,?)',
            `reminder_${hash(`${owner}:${c.id}:${kind}`)}`,
            owner,
            c.id,
            kind,
            when,
            new Date().toISOString(),
          );
      }
    }
  }
  billing(owner) {
    return this.transaction(() => this.generate(owner, today()));
  }
  suggestRentPeriod(owner, tenancyId) {
    const tenancy = this.owned('tenancies', tenancyId, owner);
    // Use the furthest recorded coverage date, so a late entry for an older
    // period cannot move the next period backwards. Legacy receipts may store
    // their coverage only in their immutable allocation snapshot.
    const previous = this.one(
      `SELECT MAX(COALESCE(
        json_extract(r.snapshot,'$.period_end'),
        (SELECT MAX(json_extract(value,'$.period_end'))
          FROM json_each(r.snapshot,'$.allocations'))
      )) AS period_end
      FROM receipts r JOIN payments p ON p.id=r.payment_id
      WHERE p.owner_id=? AND r.owner_id=? AND p.tenancy_id=?
      AND NOT EXISTS(SELECT 1 FROM reversals v WHERE v.payment_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id)`,
      owner,
      owner,
      tenancyId,
    );
    const baseline = this.one(
      'SELECT track_from FROM opening_balances WHERE tenancy_id=? AND owner_id=?',
      tenancyId,
      owner,
    )?.track_from;
    const recordedEnd =
      previous?.period_end && (!baseline || previous.period_end > baseline)
        ? previous.period_end
        : baseline || previous?.period_end;
    let start = recordedEnd || tenancy.billing_start;
    // If there is no recorded coverage and the tenancy has already ended,
    // suggest the final scheduled period ending exactly on the tenancy end.
    // Never default to a new period beginning after the tenancy has ended.
    if (!recordedEnd && tenancy.end_date && tenancy.end_date <= today()) {
      const finalStart = addMonths(tenancy.end_date, -tenancy.frequency);
      if (
        finalStart >= tenancy.start_date &&
        addMonths(finalStart, tenancy.frequency) === tenancy.end_date &&
        addMonths(tenancy.billing_start, tenancy.frequency) === tenancy.end_date
      ) {
        start = finalStart;
      }
    }
    const [anchorYear, anchorMonth] = tenancy.billing_start.split('-').map(Number);
    const [startYear, startMonth] = start.split('-').map(Number);
    const offset = (startYear - anchorYear) * 12 + startMonth - anchorMonth;
    // Preserve calendar anchors (31 Jan → 28 Feb → 31 Mar) when possible.
    const end =
      addMonths(tenancy.billing_start, offset) === start
        ? addMonths(tenancy.billing_start, offset + tenancy.frequency)
        : addMonths(start, tenancy.frequency);
    return {
      previous_period_end: recordedEnd || null,
      suggested_period_start: start,
      suggested_period_end: end,
    };
  }
  automaticPeriod(owner, body) {
    const t = this.owned('tenancies', body.tenancy_id, owner);
    if (t.cancelled_at) throw new Error('This room assignment was cancelled');
    if (t.frequency !== 1)
      throw new Error(
        'Automatic months require a monthly room assignment. Use the existing period selector for this assignment.',
      );
    const previous = this.suggestRentPeriod(owner, t.id).previous_period_end;
    const paidDate = date(body.payment_date);
    // If the assignment itself ends on the payment date (or earlier), do not
    // invent a new month starting on the payment date. For a final rent entry,
    // use the scheduled monthly period that ends at the tenancy end date.
    let start = previous || paidDate;
    if (!previous && t.end_date && paidDate >= t.end_date) {
      const finalStart = addMonths(t.end_date, -t.frequency);
      if (finalStart >= t.start_date && addMonths(finalStart, t.frequency) === t.end_date)
        start = finalStart;
    }
    const monthly = this.rentAt(owner, t.id, start);
    const amount = money(body.amount);
    const anchor = previous ? t.billing_start : start;
    const offset =
      (Number(start.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
      Number(start.slice(5, 7)) -
      Number(anchor.slice(5, 7));
    let total = 0,
      months = 0;
    const rates = [];
    while (total < amount && months < 120) {
      const periodStart = addMonths(anchor, offset + months),
        periodEnd = addMonths(anchor, offset + months + 1);
      const rate = this.rentAt(owner, t.id, periodStart);
      total += rate;
      months++;
      const previousRate = rates.at(-1);
      if (previousRate?.monthly_rate === rate) {
        previousRate.period_end = periodEnd;
        previousRate.months++;
      } else
        rates.push({
          period_start: periodStart,
          period_end: periodEnd,
          monthly_rate: rate,
          months: 1,
        });
    }
    if (total < amount) throw new Error('Record no more than 120 months at once');
    const end = addMonths(anchor, offset + months);
    return {
      ...body,
      period_start: start,
      period_end: end,
      months_covered: months,
      monthly_rate: monthly,
      rate_schedule: rates.length > 1 ? rates : undefined,
      auto_anchor: anchor,
    };
  }
  preview(owner, body) {
    if (body.auto_period) body = this.automaticPeriod(owner, body);
    const amount = money(body.amount),
      t = this.owned('tenancies', body.tenancy_id, owner);
    if (body.auto_anchor) t.billing_start = body.auto_anchor;
    if (body.tenant_id && body.tenant_id !== t.tenant_id)
      throw new Error('Selected tenant does not match the rental unit');
    const paid = date(body.payment_date);
    if (paid > today() || paid < t.start_date)
      throw new Error('Payment date must be between move-in and today');
    let charges = this.openCharges(owner, t.id).map((c) => ({ ...c }));
    if (body.auto_period && body.auto_anchor !== this.owned('tenancies', t.id, owner).billing_start)
      charges = [];
    let selected = null;
    if (body.period_start || body.period_end) {
      const start = date(body.period_start),
        end = date(body.period_end);
      if (end <= start || start < t.start_date)
        throw new Error('The period must end after it starts and cannot start before move-in');
      selected = this.selectedPeriods(owner, t, start, end);
      const through = selected.at(-1).period_start;
      // Project unposted future charges without changing financial data in preview.
      for (let index = 0; index < 1300; index++) {
        const periodStart = addMonths(t.billing_start, index * t.frequency);
        if (periodStart > through || (t.end_date && periodStart >= t.end_date)) break;
        if (!charges.some((c) => c.period_start === periodStart))
          charges.push({
            id: `charge_${hash(`${owner}:${t.id}:${periodStart}`)}`,
            owner_id: owner,
            tenancy_id: t.id,
            period_start: periodStart,
            period_end: addMonths(t.billing_start, (index + 1) * t.frequency),
            due_date: periodStart,
            amount: this.rentAt(owner, t.id, periodStart),
            balance: this.rentAt(owner, t.id, periodStart),
          });
      }
      charges.sort((a, b) => a.period_start.localeCompare(b.period_start));
      let credit = this.all(
        `SELECT p.id FROM payments p WHERE p.owner_id=? AND p.tenancy_id=?`,
        owner,
        t.id,
      ).reduce((sum, p) => sum + this.credit(p.id), 0);
      for (const c of charges) {
        const applied = Math.min(credit, c.balance);
        c.balance -= applied;
        credit -= applied;
      }
    }
    let eligible = charges.filter(
      (c) =>
        c.balance > 0 &&
        (!selected || (c.period_start >= body.period_start && c.period_end <= body.period_end)),
    );
    if (body.charge_ids !== undefined) {
      if (
        !Array.isArray(body.charge_ids) ||
        !body.charge_ids.length ||
        new Set(body.charge_ids).size !== body.charge_ids.length
      )
        throw new Error('Select unique charge IDs');
      eligible = body.charge_ids.map((id) => {
        const c = eligible.find((item) => item.id === id);
        if (!c) throw new Error('Selected charge is not outstanding on this tenancy');
        return c;
      });
    }
    let left = amount;
    const allocations = [];
    for (const c of eligible) {
      const value = Math.min(left, c.balance);
      if (value)
        allocations.push({
          charge_id: c.id,
          period_start: c.period_start,
          period_end: c.period_end,
          amount: value,
        });
      left -= value;
    }
    const selectedCharges = selected
      ? charges.filter(
          (c) => c.period_start >= body.period_start && c.period_end <= body.period_end,
        )
      : charges;
    const outstandingBefore = selectedCharges.reduce((sum, c) => sum + c.balance, 0);
    return {
      ...(body.auto_period
        ? {
            months_covered: body.months_covered,
            monthly_rate: body.monthly_rate,
            ...(body.rate_schedule ? { rate_schedule: body.rate_schedule } : {}),
          }
        : {}),
      ...(allocations.length &&
      allocations.every((a) => charges.find((c) => c.id === a.charge_id)?.opening_balance)
        ? { opening_balance_settlement: true }
        : {}),
      allocations,
      credit: left,
      period_start: body.period_start || allocations[0]?.period_start || null,
      period_end: body.period_end || allocations.at(-1)?.period_end || null,
      remaining: Math.max(0, outstandingBefore - (amount - left)),
      selected_due: selectedCharges.reduce((sum, c) => sum + c.amount, 0),
      selected_paid:
        selectedCharges.reduce((sum, c) => sum + c.amount - c.balance, 0) + (amount - left),
      portfolio_remaining: Math.max(
        0,
        charges.reduce((sum, c) => sum + c.balance, 0) - (amount - left),
      ),
    };
  }
  pay(owner, body) {
    const key = text(body.request_key, 'Payment request key', 100);
    const normalized = {
      tenancy_id: body.tenancy_id,
      amount: money(body.amount),
      payment_date: date(body.payment_date),
      notes: String(body.notes || '').slice(0, 1000),
      charge_ids: body.charge_ids ?? null,
      period_start: body.period_start || null,
      period_end: body.period_end || null,
    };
    if (body.tenant_id) normalized.tenant_id = body.tenant_id;
    if (body.auto_period) normalized.auto_period = true;
    const fingerprint = hash(JSON.stringify(normalized));
    return this.transaction(() => {
      const existing = this.one(
        'SELECT * FROM payments WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (existing) {
        if (existing.request_hash !== fingerprint)
          throw Object.assign(
            new Error('This request key was used for different payment details'),
            { status: 409 },
          );
        return this.receipt(
          owner,
          this.one('SELECT id FROM receipts WHERE payment_id=?', existing.id).id,
        );
      }
      if (body.auto_period) {
        body = this.automaticPeriod(owner, body);
        const current = this.owned('tenancies', body.tenancy_id, owner);
        if (current.billing_start !== body.auto_anchor) {
          // Only the first receipt establishes its payment-date calendar anchor.
          if (this.one('SELECT id FROM payments WHERE tenancy_id=? LIMIT 1', current.id))
            throw new Error(
              'Review this assignment’s existing rent records before changing its calendar',
            );
          // Retain immutable generated rows. Retire only dates outside the new calendar.
          for (const c of this.openCharges(owner, current.id)) {
            let aligned = false;
            try {
              const index = this.periodIndex(
                { ...current, billing_start: body.auto_anchor },
                c.period_start,
              );
              aligned = c.period_end === addMonths(body.auto_anchor, index + 1);
            } catch {}
            if (!aligned)
              this.run(
                'INSERT OR IGNORE INTO charge_voids VALUES(?,?,?,?)',
                c.id,
                owner,
                'First receipt establishes payment-date rent calendar',
                new Date().toISOString(),
              );
          }
          this.run('UPDATE tenancies SET billing_start=? WHERE id=?', body.auto_anchor, current.id);
          this.audit(owner, 'tenancy.billing_anchor', current.id, {
            before: current.billing_start,
            after: body.auto_anchor,
          });
        }
      }
      // Refresh only the tenancy being paid. Rebuilding the entire landlord portfolio
      // on every rent save made saving slow as the number of tenants grew.
      const tenancy = this.owned('tenancies', body.tenancy_id, owner);
      if (body.period_start || body.period_end) {
        const selected = this.selectedPeriods(
          owner,
          tenancy,
          date(body.period_start),
          date(body.period_end),
        );
        this.ensureCharges(owner, tenancy, selected.at(-1).period_start);
      } else {
        this.ensureCharges(owner, tenancy, today());
      }
      this.applyCredits(owner, tenancy);
      const allocation = this.preview(owner, body);
      const id = randomUUID();
      const issued = new Date().toISOString();
      this.run(
        'INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        normalized.tenancy_id,
        normalized.amount,
        normalized.payment_date,
        normalized.notes,
        key,
        fingerprint,
        issued,
      );
      for (const a of allocation.allocations) {
        this.run(
          'INSERT INTO allocations VALUES (?,?,?,?)',
          randomUUID(),
          id,
          a.charge_id,
          a.amount,
        );
      }
      const details = this.one(
        `SELECT t.name tenant_name,t.phone tenant_phone,u.number unit,
        p.name property,p.address,p.district,l.name landlord,l.phone landlord_phone
        FROM tenancies n JOIN tenants t ON t.id=n.tenant_id JOIN units u ON u.id=n.unit_id
        JOIN properties p ON p.id=u.property_id JOIN landlords l ON l.id=n.owner_id
        WHERE n.id=? AND n.owner_id=?`,
        body.tenancy_id,
        owner,
      );
      const receiptId = randomUUID();
      this.run('UPDATE receipt_sequence SET value=value+1 WHERE id=1');
      const number = `A${String(this.one('SELECT value FROM receipt_sequence WHERE id=1').value).padStart(3, '0')}`;
      const snapshot = {
        financial_version: 2,
        ...details,
        estate_name:
          this.one('SELECT estate_name FROM estate_profiles WHERE owner_id=?', owner)
            ?.estate_name || details.landlord,
        number,
        issued,
        payment_id: id,
        payment_date: normalized.payment_date,
        amount: normalized.amount,
        amount_words: `${inWords(normalized.amount)} Ugandan shillings only`,
        method: 'Cash',
        notes: normalized.notes,
        ...allocation,
        balance_display:
          allocation.remaining === 0
            ? 'Nil'
            : `UGX ${new Intl.NumberFormat('en-UG').format(allocation.remaining)}`,
      };
      this.run(
        'INSERT INTO receipts VALUES (?,?,?,?,?)',
        receiptId,
        owner,
        id,
        number,
        JSON.stringify(snapshot),
      );
      this.audit(owner, 'payment.record', id, { receipt_id: receiptId, amount: body.amount });
      return this.receipt(owner, receiptId);
    });
  }
  receipt(owner, id) {
    const r = this.owned('receipts', id, owner);
    const correction =
      this.one(
        `SELECT x.reason,x.created_at,r.id replacement_receipt_id
      FROM payment_corrections x LEFT JOIN receipts r ON r.payment_id=x.replacement_payment_id
      WHERE x.original_payment_id=? AND x.owner_id=?`,
        r.payment_id,
        owner,
      ) || null;
    return {
      id: r.id,
      ...JSON.parse(r.snapshot),
      correction,
      notes_history: this.all(
        'SELECT note,created_at FROM record_notes WHERE owner_id=? AND payment_id=? ORDER BY created_at',
        owner,
        r.payment_id,
      ),
      reversal:
        this.one('SELECT reason,created_at FROM reversals WHERE payment_id=?', r.payment_id) ||
        null,
    };
  }
  correct(owner, id, body) {
    return this.transaction(() => {
      const original = this.owned('payments', id, owner);
      if (this.one('SELECT id FROM reversals WHERE payment_id=?', id))
        throw new Error('This historical record is inactive');
      const previous = this.one(
        'SELECT * FROM payment_corrections WHERE original_payment_id=? AND owner_id=?',
        id,
        owner,
      );
      if (previous) {
        const replacement = this.owned('payments', previous.replacement_payment_id, owner);
        if (
          replacement.request_key !== body.request_key ||
          previous.reason !== String(body.reason || '').trim()
        )
          throw Object.assign(
            new Error('This record has already been corrected. Open its replacement receipt.'),
            { status: 409 },
          );
        return this.pay(owner, { ...body, tenancy_id: original.tenancy_id });
      }
      const reason = text(body.reason, 'Reason for correction', 1000);
      if (
        this.one(
          'SELECT id FROM payments WHERE owner_id=? AND request_key=?',
          owner,
          body.request_key,
        )
      ) {
        throw Object.assign(
          new Error(
            'Use a new correction request key; this one belongs to an existing rent record',
          ),
          { status: 409 },
        );
      }
      const correctionId = randomUUID();
      this.run(
        'INSERT INTO payment_corrections VALUES (?,?,?,?,?,?)',
        correctionId,
        owner,
        id,
        null,
        reason,
        new Date().toISOString(),
      );
      const replacement = this.pay(owner, { ...body, tenancy_id: original.tenancy_id });
      this.run(
        'UPDATE payment_corrections SET replacement_payment_id=? WHERE id=?',
        replacement.payment_id,
        correctionId,
      );
      this.audit(owner, 'record.correct', id, {
        replacement_payment_id: replacement.payment_id,
        reason,
      });
      return replacement;
    });
  }
  deleteProperty(owner, id) {
    return this.transaction(() => {
      const property = this.owned('properties', id, owner);
      if (property.deleted_at) return { id, deleted: true };
      const active = this.one(
        'SELECT t.id FROM tenancies t JOIN units u ON u.id=t.unit_id WHERE u.property_id=? AND t.owner_id=? AND t.cancelled_at IS NULL AND (t.end_date IS NULL OR t.end_date>?) LIMIT 1',
        id,
        owner,
        today(),
      );
      if (active)
        throw new Error(
          'Move out or end all current and future room assignments before deleting this property.',
        );
      this.run(
        'UPDATE properties SET deleted_at=?,archived=1 WHERE id=? AND owner_id=?',
        new Date().toISOString(),
        id,
        owner,
      );
      this.audit(owner, 'property.delete', id, { name: property.name, history_preserved: true });
      return { id, deleted: true };
    });
  }
  addNumberedUnits(owner, id, body) {
    return this.transaction(() => {
      const property = this.owned('properties', id, owner);
      if (property.archived || property.deleted_at)
        throw new Error('This property is not available for new units.');
      const numbers = unitNumbers(body);
      const existing = new Set(
        this.all('SELECT number FROM units WHERE property_id=? AND owner_id=?', id, owner).map(
          (u) => u.number.toLowerCase(),
        ),
      );
      const duplicate = numbers.find((n) => existing.has(n.toLowerCase()));
      if (duplicate)
        throw new Error('Unit ' + duplicate + ' already exists. Choose an unused range.');
      const type = body.unit_type || 'single';
      const rent =
        (body.rent !== undefined && body.rent !== '' ? body.rent : null) ??
        (type === 'commercial'
          ? property.commercial_rent
          : type === 'house'
            ? property.house_rent
            : type === 'double'
              ? property.double_rent
              : property.single_rent);
      const units = numbers.map((number) =>
        this.create(owner, 'units', {
          property_id: id,
          number,
          rent: Number(rent),
          unit_type: type,
        }),
      );
      this.audit(owner, 'property.units_added', id, {
        count: units.length,
        first: numbers[0],
        last: numbers.at(-1),
      });
      return { ids: units.map((u) => u.id), count: units.length };
    });
  }
  edit(owner, kind, id, body) {
    return this.transaction(() => {
      const old = this.owned(kind, id, owner);
      if (
        old.deleted_at ||
        (kind === 'units' && this.owned('properties', old.property_id, owner).deleted_at)
      )
        throw new Error('This property has been deleted.');
      if (kind === 'properties') {
        const archived =
          body.archived === undefined ? old.archived : Number(Boolean(body.archived));
        if (old.archived && !archived)
          assertUnitCapacity(
            this,
            owner,
            this.one('SELECT COUNT(*) n FROM units WHERE property_id=? AND archived=0', id).n,
          );
        if (
          archived &&
          this.one(
            `SELECT t.id FROM tenancies t JOIN units u ON u.id=t.unit_id WHERE u.property_id=? AND t.owner_id=? AND t.cancelled_at IS NULL AND (t.end_date IS NULL OR t.end_date>?) LIMIT 1`,
            id,
            owner,
            today(),
          )
        )
          throw new Error('End active room assignments before archiving this property');
        this.run(
          'UPDATE properties SET name=?,address=?,district=?,type=?,archived=? WHERE id=? AND owner_id=?',
          text(body.name ?? old.name, 'Property name'),
          text(body.address ?? old.address, 'Address'),
          text(body.district ?? old.district, 'District'),
          text(body.type ?? old.type, 'Type'),
          archived,
          id,
          owner,
        );
        if (body.single_rent !== undefined || body.double_rent !== undefined)
          this.run(
            'UPDATE properties SET single_rent=?,double_rent=? WHERE id=? AND owner_id=?',
            body.single_rent ? money(Number(body.single_rent)) : old.single_rent,
            body.double_rent ? money(Number(body.double_rent)) : old.double_rent,
            id,
            owner,
          );
        if (body.commercial_rent)
          this.run(
            'UPDATE properties SET commercial_rent=? WHERE id=? AND owner_id=?',
            money(Number(body.commercial_rent)),
            id,
            owner,
          );
        if (body.house_rent)
          this.run(
            'UPDATE properties SET house_rent=? WHERE id=? AND owner_id=?',
            money(Number(body.house_rent)),
            id,
            owner,
          );
      } else if (kind === 'units') {
        const archived =
          body.archived === undefined ? old.archived : Number(Boolean(body.archived));
        if (old.archived && !archived && !this.owned('properties', old.property_id, owner).archived)
          assertUnitCapacity(this, owner);
        if (
          archived &&
          this.one(
            'SELECT id FROM tenancies WHERE unit_id=? AND cancelled_at IS NULL AND (end_date IS NULL OR end_date>?)',
            id,
            today(),
          )
        )
          throw new Error('End active room assignments before archiving this unit');
        this.run('UPDATE units SET archived=? WHERE id=? AND owner_id=?', archived, id, owner);
        const unavailable =
          body.unavailable === undefined ? old.unavailable : Number(Boolean(body.unavailable));
        if (
          unavailable &&
          this.one(
            'SELECT id FROM tenancies WHERE owner_id=? AND unit_id=? AND cancelled_at IS NULL AND (end_date IS NULL OR end_date>?) LIMIT 1',
            owner,
            id,
            today(),
          )
        )
          throw new Error('End active room assignments before marking a unit unavailable');
        this.run(
          'UPDATE units SET number=?,rent=?,unavailable=? WHERE id=? AND owner_id=?',
          text(body.number ?? old.number, 'Unit number', 40),
          money(Number(body.rent ?? old.rent)),
          unavailable,
          id,
          owner,
        );
        const roomType = body.unit_type ?? old.unit_type;
        if (!['single', 'double', 'house', 'commercial'].includes(roomType))
          throw new Error('Select a single room, double room, family house or commercial house');
        this.run('UPDATE units SET unit_type=? WHERE id=? AND owner_id=?', roomType, id, owner);
      } else if (kind === 'tenants') {
        this.run(
          'UPDATE tenants SET name=?,phone=?,emergency_name=?,emergency_phone=?,notes=? WHERE id=? AND owner_id=?',
          text(body.name ?? old.name, 'Tenant name'),
          text(body.phone ?? old.phone, 'Telephone', 30),
          String(body.emergency_name ?? old.emergency_name).slice(0, 200),
          String(body.emergency_phone ?? old.emergency_phone).slice(0, 30),
          String(body.notes ?? old.notes).slice(0, 1000),
          id,
          owner,
        );
      } else throw new Error('Unsupported record type');
      this.audit(owner, `edit.${kind}`, id, { before: old, after: this.owned(kind, id, owner) });
      return { id };
    });
  }
  endTenancy(owner, id, endDate) {
    return this.transaction(() => {
      const t = this.owned('tenancies', id, owner),
        end = date(endDate);
      if (t.cancelled_at) throw new Error('This room assignment was cancelled');
      if (end <= t.start_date) throw new Error('Move-out date must be after move-in');
      if (t.end_date && end > t.end_date)
        throw new Error(
          `Move-out is already set for ${t.end_date}. Choose that date or an earlier date to end this rental`,
        );
      for (const c of this.openCharges(owner, id).filter((c) => c.period_start >= end)) {
        // Paid allocations and their original coverage remain part of the cash history.
        if (c.balance !== c.amount) continue;
        this.run(
          'INSERT INTO charge_voids VALUES (?,?,?,?)',
          c.id,
          owner,
          'Room assignment ended before this charge begins',
          new Date().toISOString(),
        );
      }
      this.run('UPDATE tenancies SET end_date=? WHERE id=? AND owner_id=?', end, id, owner);
      this.audit(owner, 'tenancy.end', id, {
        end_date: end,
        recorded_coverage_end: this.suggestRentPeriod(owner, id).previous_period_end,
      });
      return { id, end_date: end };
    });
  }
  changeRent(owner, id, body) {
    return this.transaction(() => {
      const t = this.owned('tenancies', id, owner),
        effective = date(body.effective_date),
        rent = money(Number(body.rent));
      if (t.cancelled_at) throw new Error('This room assignment was cancelled');
      this.periodIndex(t, effective);
      if (effective < today()) throw new Error('Rent changes must take effect today or later');
      if (t.end_date && effective >= t.end_date)
        throw new Error('The rental ends before this rate takes effect');
      if (
        this.one(
          `SELECT id FROM charges WHERE tenancy_id=? AND owner_id=? AND period_start>=?
        AND NOT EXISTS(SELECT 1 FROM charge_voids v WHERE v.charge_id=charges.id) LIMIT 1`,
          id,
          owner,
          effective,
        )
      )
        throw new Error(
          'Rent has already been billed for that date. Choose a future unbilled period.',
        );
      const rateId = randomUUID();
      this.run('INSERT INTO rent_rates VALUES (?,?,?,?,?)', rateId, owner, id, effective, rent);
      this.audit(owner, 'rent.change', id, { effective_date: effective, rent });
      return { id: rateId, effective_date: effective, rent };
    });
  }
  report(owner, query = {}) {
    const from = date(query.from || `${today().slice(0, 4)}-01-01`),
      to = date(query.to || today());
    if (to < from) throw new Error('Report end must be on or after its start date');
    if (query.property_id) this.owned('properties', query.property_id, owner);
    if (query.tenant_id) this.owned('tenants', query.tenant_id, owner);
    const portfolio = this.portfolio(owner);
    const tenancies = portfolio.tenancies.filter(
      (t) =>
        (!query.tenant_id || t.tenant_id === query.tenant_id) &&
        (!query.property_id ||
          portfolio.units.find((u) => u.id === t.unit_id)?.property_id === query.property_id),
    );
    const tenancyIds = new Set(tenancies.map((t) => t.id));
    const payments = portfolio.payments
      .filter((p) => tenancyIds.has(p.tenancy_id) && p.payment_date >= from && p.payment_date <= to)
      .map((p) => ({ ...p, snapshot: this.receipt(owner, p.receipt_id) }));
    const charges = portfolio.charges
      .filter((c) => tenancyIds.has(c.tenancy_id) && c.due_date >= from && c.due_date <= to)
      .map((c) => {
        const t = tenancies.find((t) => t.id === c.tenancy_id),
          unit = portfolio.units.find((u) => u.id === t.unit_id),
          property = portfolio.properties.find((p) => p.id === unit.property_id);
        return {
          ...c,
          tenant_name: portfolio.tenants.find((n) => n.id === t.tenant_id).name,
          property: property.name,
          property_id: property.id,
          unit: unit.number,
        };
      });
    const valid = payments.filter((p) => !p.reversed && !p.corrected);
    const buckets = (size) => {
      const map = new Map();
      for (const p of valid) {
        const period = p.payment_date.slice(0, size);
        map.set(period, (map.get(period) || 0) + p.amount);
      }
      return [...map]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([period, amount]) => ({ period, amount }));
    };
    const properties = portfolio.properties.filter(
      (p) => !query.property_id || p.id === query.property_id,
    );
    const units = portfolio.units.filter(
      (u) => !query.property_id || u.property_id === query.property_id,
    );
    const active = portfolio.tenancies.filter(
      (t) => t.start_date <= today() && (!t.end_date || t.end_date > today()),
    );
    const occupancyUnits = units.filter(
      (u) =>
        !u.archived &&
        !properties.find((p) => p.id === u.property_id)?.archived &&
        !properties.find((p) => p.id === u.property_id)?.deleted_at,
    );
    const occupied = occupancyUnits.filter((u) => active.some((t) => t.unit_id === u.id)).length,
      unavailable = occupancyUnits.filter((u) => u.unavailable).length;
    return {
      from,
      to,
      property_id: query.property_id || null,
      tenant_id: query.tenant_id || null,
      properties,
      tenants: portfolio.tenants,
      summary: {
        cash: valid.reduce((s, p) => s + p.amount, 0),
        billed: charges.reduce((s, c) => s + c.amount, 0),
        balance: charges.reduce((s, c) => s + c.balance, 0),
        overdue: charges.filter((c) => c.due_date < today()).reduce((s, c) => s + c.balance, 0),
        credit: valid.reduce((s, p) => s + this.credit(p.id), 0),
      },
      payments,
      charges,
      collection: {
        records: valid.length,
        units: new Set(valid.map((p) => tenancies.find((t) => t.id === p.tenancy_id).unit_id)).size,
      },
      by_day: buckets(10),
      by_month: buckets(7),
      by_year: buckets(4),
      by_property: properties.map((p) => ({
        id: p.id,
        name: p.name,
        amount: valid
          .filter(
            (item) =>
              portfolio.units.find(
                (u) => u.id === portfolio.tenancies.find((t) => t.id === item.tenancy_id).unit_id,
              )?.property_id === p.id,
          )
          .reduce((s, item) => s + item.amount, 0),
      })),
      occupancy: {
        total: occupancyUnits.length,
        occupied,
        vacant: occupancyUnits.length - occupied - unavailable,
        unavailable,
      },
      balance_basis:
        'Current unpaid balance of charges due within the selected date range; cash uses actual payment date.',
    };
  }
  reverse(owner, id, reason) {
    return this.transaction(() => {
      this.owned('payments', id, owner);
      const existing = this.one('SELECT * FROM reversals WHERE payment_id=?', id);
      if (existing) return { id: existing.id };
      const reversal = randomUUID();
      this.run(
        'INSERT INTO reversals VALUES (?,?,?,?,?)',
        reversal,
        owner,
        id,
        text(reason, 'Reversal reason', 1000),
        new Date().toISOString(),
      );
      this.audit(owner, 'payment.reverse', id, { reason });
      return { id: reversal };
    });
  }
  portfolio(owner) {
    this.billing(owner);
    const properties = this.all('SELECT * FROM properties WHERE owner_id=?', owner);
    const units = this.all('SELECT * FROM units WHERE owner_id=?', owner);
    const tenants = this.all('SELECT * FROM tenants WHERE owner_id=?', owner);
    const tenancies = this.all('SELECT * FROM tenancies WHERE owner_id=?', owner).map((t) =>
      t.cancelled_at ? { ...t, end_date: t.cancelled_at } : t,
    );
    const charges = tenancies.flatMap((t) => this.openCharges(owner, t.id));
    const payments = this.all(
      `SELECT p.*,r.id receipt_id, r.number receipt_number,
      EXISTS(SELECT 1 FROM reversals v WHERE v.payment_id=p.id) reversed,
      EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=p.id) corrected
      FROM payments p JOIN receipts r ON r.payment_id=p.id WHERE p.owner_id=? ORDER BY p.created_at DESC`,
      owner,
    );
    const cash = payments
      .filter((p) => !p.reversed && !p.corrected)
      .reduce((s, p) => s + p.amount, 0);
    const billed = charges.reduce((s, c) => s + c.amount, 0);
    const balance = charges.reduce((s, c) => s + c.balance, 0);
    const credit = payments
      .filter((p) => !p.reversed && !p.corrected)
      .reduce((s, p) => s + this.credit(p.id), 0);
    for (const total of [cash, billed, balance, credit]) {
      if (!Number.isSafeInteger(total))
        throw new Error('Properties aggregate exceeds safe integer range');
    }
    const current = tenancies.filter(
      (t) => t.start_date <= today() && (!t.end_date || t.end_date > today()),
    );
    const tenancyTenants = new Map(tenancies.map((t) => [t.id, t.tenant_id]));
    const balances = new Map();
    const overdueTenants = new Set();
    for (const charge of charges) {
      if (charge.balance <= 0) continue;
      const tenantId = tenancyTenants.get(charge.tenancy_id);
      if (!tenantId) continue;
      balances.set(tenantId, (balances.get(tenantId) || 0) + charge.balance);
      if (charge.due_date < today()) overdueTenants.add(tenantId);
    }
    const visiblePropertyIds = new Set(
      properties.filter((p) => !p.deleted_at && !p.archived).map((p) => p.id),
    );
    const visibleUnits = units.filter((u) => !u.archived && visiblePropertyIds.has(u.property_id));
    const occupied = new Set(current.map((t) => t.unit_id)).size;
    const unavailable = visibleUnits.filter((u) => u.unavailable).length;
    const monthlyExpected = current.reduce(
      (s, t) => s + this.rentAt(owner, t.id, today()) / t.frequency,
      0,
    );
    return {
      properties,
      subscription: planAccess(this, owner),
      units,
      tenants: tenants.map((t) => ({ ...t, outstanding_balance: balances.get(t.id) || 0 })),
      tenancies: tenancies.map((t) => ({ ...t, current_rent: this.rentAt(owner, t.id, today()) })),
      charges,
      payments,
      summary: {
        cash,
        billed,
        balance,
        credit,
        overdue: charges.filter((c) => c.due_date < today()).reduce((s, c) => s + c.balance, 0),
        occupied,
        vacant: visibleUnits.length - occupied - unavailable,
        unavailable,
        occupancy: visibleUnits.length ? Math.round((occupied / visibleUnits.length) * 100) : 0,
        expected_monthly: Math.round(monthlyExpected),
        outstanding_tenants: balances.size,
        overdue_tenants: overdueTenants.size,
      },
      today: today(),
      refreshed_at: this.one('SELECT refreshed_at FROM billing_state WHERE owner_id=?', owner)
        ?.refreshed_at,
      reconciliation_issues: this.all(
        'SELECT * FROM reconciliation_issues WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM payment_corrections x WHERE x.original_payment_id=reconciliation_issues.payment_id)',
        owner,
      ),
      notifications: this.all(
        'SELECT * FROM notifications WHERE owner_id=? ORDER BY scheduled_date DESC LIMIT 100',
        owner,
      ),
      rates: this.all('SELECT * FROM rent_rates WHERE owner_id=? ORDER BY effective_date', owner),
    };
  }
}
