import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { hash, text, today } from './ledger.mjs';
import { planAccess } from './plan-policy.mjs';
import { smsSegments } from './sms.mjs';
const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
const stamp = () => new Date().toISOString();
const phone = (n) => {
  n = String(n || '').replace(/[ ()-]/g, '');
  return /^(?:0|\+256)7\d{8}$/.test(n) ? (n.startsWith('0') ? '+256' + n.slice(1) : n) : null;
};
export class Messaging {
  constructor(
    db,
    billing,
    { wake = async () => {}, suspended = () => false, deliveryToken = '', day = today } = {},
  ) {
    Object.assign(this, { db, billing, wake, suspended, deliveryToken, day });
    db.db
      .exec(`CREATE TABLE IF NOT EXISTS sms_auto_days(owner_id TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(owner_id,day));
      CREATE TABLE IF NOT EXISTS sms_auto_attempts(owner_id TEXT NOT NULL,tenant_id TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(owner_id,tenant_id,day));`);
  }
  recipients(owner) {
    return this.db
      .all(
        `SELECT t.id,t.name,t.phone,EXISTS(SELECT 1 FROM sms_optouts o WHERE o.owner_id=t.owner_id AND o.tenant_id=t.id) opted_out
      FROM tenants t LEFT JOIN tenant_lifecycle l ON l.tenant_id=t.id AND l.owner_id=t.owner_id
      WHERE t.owner_id=? AND COALESCE(l.state,'active')='active' ORDER BY t.name,t.id`,
        owner,
      )
      .map((t) => ({
        ...t,
        valid_phone: !!phone(t.phone),
        assignments: this.db.all(
          `SELECT n.unit_id,u.property_id,u.number,p.name building FROM tenancies n JOIN units u ON u.id=n.unit_id JOIN properties p ON p.id=u.property_id
        WHERE n.owner_id=? AND n.tenant_id=? AND n.start_date<=? AND (n.end_date IS NULL OR n.end_date>?)`,
          owner,
          t.id,
          this.day(),
          this.day(),
        ),
      }));
  }
  overview(owner) {
    return {
      settings: this.db.one('SELECT * FROM sms_settings WHERE owner_id=?', owner) || {
        automatic: 0,
        consent: 0,
      },
      recipients: this.recipients(owner),
      batches: this.db
        .all('SELECT * FROM sms_batches WHERE owner_id=? ORDER BY created_at DESC LIMIT 30', owner)
        .map((b) => ({
          ...b,
          items: this.db.all(
            `SELECT u.id,u.recipient,u.status,COALESCE(d.status,u.status) delivery_status,COALESCE(s.included,u.included)+COALESCE(s.purchased,u.purchased) credits FROM sms_batch_items i JOIN sms_usage u ON u.id=i.usage_id LEFT JOIN sms_segments s ON s.usage_id=u.id LEFT JOIN sms_delivery d ON d.usage_id=u.id WHERE i.batch_id=? ORDER BY u.created_at,u.id`,
            b.id,
          ),
        })),
      automation: this.db.all(
        'SELECT day,status FROM sms_auto_days WHERE owner_id=? ORDER BY day DESC LIMIT 7',
        owner,
      ),
    };
  }
  settings(owner, body) {
    if (typeof body.automatic !== 'boolean')
      throw fail('Choose whether automatic reminders are enabled.');
    if (body.automatic && planAccess(this.db, owner).name === 'Nyumba Free')
      throw fail('Automatic reminders require Plus, Pro or Lifetime.', 403);
    if (body.automatic && body.consent !== true)
      throw fail('Confirm tenant messaging permission before enabling automatic reminders.');
    this.db.transaction(() => {
      if (body.optout_ids !== undefined) {
        if (!Array.isArray(body.optout_ids) || body.optout_ids.length > 1000)
          throw fail('Invalid opt-out selection');
        for (const id of body.optout_ids) this.db.owned('tenants', id, owner);
        this.db.run('DELETE FROM sms_optouts WHERE owner_id=?', owner);
        for (const id of new Set(body.optout_ids))
          this.db.run('INSERT INTO sms_optouts VALUES(?,?)', owner, id);
      }
      this.db.run(
        'INSERT INTO sms_settings VALUES(?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET automatic=excluded.automatic,consent=excluded.consent,updated_at=excluded.updated_at',
        owner,
        body.automatic ? 1 : 0,
        body.consent ? 1 : 0,
        stamp(),
      );
      this.db.audit(owner, 'sms.settings_changed', owner, { automatic: !!body.automatic });
    });
    return { ok: true };
  }
  async create(owner, body) {
    if (body.confirm !== true || body.consent !== true)
      throw fail('Confirm the message, recipients and their messaging permission.');
    const message = text(body.message, 'SMS message', 1600),
      key = text(body.request_key, 'Request key', 100);
    if (!['all', 'selected', 'building'].includes(body.mode)) throw fail('Choose SMS recipients');
    const ids = body.tenant_ids || [];
    if (!Array.isArray(ids) || ids.length > 1000 || ids.some((id) => typeof id !== 'string'))
      throw fail('Select up to 1,000 tenants per broadcast.');
    const fingerprint = hash(
      JSON.stringify({
        message,
        mode: body.mode,
        ids: [...new Set(ids)].sort(),
        building: body.building_id || null,
      }),
    );
    const batch = this.db.transaction(() => {
      const prior = this.db.one(
        'SELECT * FROM sms_batches WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (prior) {
        if (prior.payload_hash !== fingerprint)
          throw fail('Request key belongs to another message', 409);
        return prior;
      }
      for (const id of ids) this.db.owned('tenants', id, owner);
      if (body.mode === 'building') this.db.owned('properties', body.building_id, owner);
      const contacts = this.recipients(owner),
        blockedPhones = new Set(contacts.filter((t) => t.opted_out).map((t) => phone(t.phone)));
      const eligible = contacts.filter(
        (t) =>
          !t.opted_out &&
          !blockedPhones.has(phone(t.phone)) &&
          t.valid_phone &&
          (body.mode === 'all' ||
            (body.mode === 'selected' && ids.includes(t.id)) ||
            (body.mode === 'building' &&
              t.assignments.some((a) => a.property_id === body.building_id))),
      );
      const unique = [...new Map(eligible.map((t) => [phone(t.phone), t])).values()];
      if (!unique.length)
        throw fail('No eligible recipients selected. Check phone numbers and opt-outs.');
      if (unique.length > 1000)
        throw fail('Send building or selected batches of up to 1,000 recipients.');
      const budget = this.billing.smsBalance(owner),
        required = smsSegments(message) * unique.length;
      if (budget.total_available < required)
        throw fail(
          `This message requires ${required} credits; ${budget.total_available} are available.`,
          409,
        );
      const id = randomUUID(),
        now = stamp();
      this.db.run(
        'INSERT INTO sms_batches VALUES(?,?,?,?,?,?,?)',
        id,
        owner,
        key,
        fingerprint,
        message,
        now,
        now,
      );
      for (const tenant of unique) {
        const entry = this.billing.reserveSms(owner, {
          request_key: 'bulk:' + id + ':' + tenant.id,
          fingerprint: hash(id + ':' + tenant.id),
          budget,
          compose: () => ({ recipient: tenant.phone, message }),
        });
        this.db.run('INSERT INTO sms_batch_items VALUES(?,?,?)', id, entry.id, tenant.id);
      }
      this.db.audit(owner, 'sms.broadcast_confirmed', id, {
        recipients: unique.length,
        credits: required,
        consent: true,
      });
      return this.db.one('SELECT * FROM sms_batches WHERE id=?', id);
    });
    await this.wake();
    return { ok: true, id: batch.id };
  }
  async enqueueDay(day = this.day()) {
    // No backfill: only today's run is queued. A missed day never sends late.
    if (day !== this.day()) return;
    this.db.run("UPDATE sms_auto_days SET status='missed' WHERE status='queued' AND day<?", day);
    for (const row of this.db.all(
      'SELECT owner_id FROM sms_settings WHERE automatic=1 AND consent=1',
    ))
      this.db.run("INSERT OR IGNORE INTO sms_auto_days VALUES(?,?,'queued')", row.owner_id, day);
    await this.wake();
  }
  pending() {
    if (!this.billing.smsProvider) return 0;
    return (
      this.db.one("SELECT COUNT(*) n FROM sms_usage WHERE status='queued'").n +
      this.db.one(
        "SELECT COUNT(*) n FROM sms_auto_days WHERE status='queued' AND day=?",
        this.day(),
      ).n
    );
  }
  async tick() {
    this.db.run(
      "UPDATE sms_usage SET status='unknown',updated_at=? WHERE status='sending' AND updated_at<?",
      stamp(),
      new Date(Date.now() - 120000).toISOString(),
    );
    const queued = this.db.one(
      "SELECT * FROM sms_usage WHERE status='queued' ORDER BY created_at,id LIMIT 1",
    );
    if (queued) {
      const item = this.db.one('SELECT tenant_id FROM sms_batch_items WHERE usage_id=?', queued.id);
      const autoBatch = this.db.one(
        "SELECT b.id FROM sms_batch_items i JOIN sms_batches b ON b.id=i.batch_id WHERE i.usage_id=? AND substr(b.id,1,5)='auto:'",
        queued.id,
      );
      const contacts = item ? this.recipients(queued.owner_id) : [];
      const unavailable =
        (autoBatch && !autoBatch.id.endsWith(':' + this.day())) ||
        contacts.some((t) => t.opted_out && phone(t.phone) === queued.recipient) ||
        this.suspended(queued.owner_id) ||
        (item &&
          !contacts.some(
            (t) => t.id === item.tenant_id && !t.opted_out && phone(t.phone) === queued.recipient,
          ));
      if (unavailable)
        this.db.run(
          "UPDATE sms_usage SET status='failed',updated_at=? WHERE id=? AND status='queued'",
          stamp(),
          queued.id,
        );
      else if (this.billing.smsProvider) await this.billing.dispatchSms(queued.owner_id, queued.id);
      return;
    }
    const job = this.db.one(
      "SELECT * FROM sms_auto_days WHERE status='queued' AND day=? LIMIT 1",
      this.day(),
    );
    if (!job) return;
    const owner = job.owner_id,
      config = this.db.one('SELECT * FROM sms_settings WHERE owner_id=?', owner);
    if(!this.billing.smsProvider){this.db.run("UPDATE sms_auto_days SET status='provider_unavailable' WHERE owner_id=? AND day=?",owner,job.day);return;}
    if (
      this.suspended(owner) ||
      !config?.automatic ||
      planAccess(this.db, owner).name === 'Nyumba Free'
    ) {
      this.db.run(
        "UPDATE sms_auto_days SET status='skipped' WHERE owner_id=? AND day=?",
        owner,
        job.day,
      );
      return;
    }
    this.db.generate(owner, this.day());
    const due = this.db.all(
      `SELECT DISTINCT t.tenant_id,n.charge_id,c.due_date FROM notifications n JOIN charges c ON c.id=n.charge_id JOIN tenancies t ON t.id=c.tenancy_id
      WHERE n.owner_id=? AND n.scheduled_date=? AND n.kind IN ('seven-days','three-days','one-day','overdue') ORDER BY c.due_date`,
      owner,
      job.day,
    );
    const tenants = this.recipients(owner),
      seen = new Set();
    let blocked = false;
    for (const row of due) {
      if (seen.has(row.tenant_id)) continue;
      seen.add(row.tenant_id);
      const tenant = tenants.find(
        (t) => t.id === row.tenant_id && !t.opted_out && t.valid_phone && t.assignments.length,
      );
      if (!tenant) continue;
      if (
        this.db.one(
          'SELECT status FROM sms_auto_attempts WHERE owner_id=? AND tenant_id=? AND day=?',
          owner,
          tenant.id,
          job.day,
        )
      )
        continue;
      const assignment = this.db.one('SELECT tenancy_id FROM charges WHERE id=?', row.charge_id);
      const charge = this.db
        .openCharges(owner, assignment.tenancy_id)
        .find((c) => c.id === row.charge_id);
      if (!charge?.balance) continue;
      const message = `Hello ${Array.from(tenant.name).slice(0, 32).join('')}, rent of UGX ${charge.balance.toLocaleString('en-UG')} is due ${row.due_date}. Please contact your landlord. Nyumba.`;
      try {
        this.db.transaction(() => {
          const entry = this.billing.reserveSms(owner, {
            request_key: 'auto:' + tenant.id + ':' + job.day,
            fingerprint: hash('auto:' + tenant.id + ':' + job.day),
            compose: () => ({ recipient: tenant.phone, message }),
          });
          this.db.run(
            'INSERT OR IGNORE INTO sms_auto_attempts VALUES(?,?,?,?)',
            owner,
            tenant.id,
            job.day,
            'queued',
          );
          // Opt-outs/tenant movement are rechecked before dispatch.
          const batch = 'auto:' + owner + ':' + job.day;
          this.db.run(
            'INSERT OR IGNORE INTO sms_batches VALUES(?,?,?,?,?,?,?)',
            batch,
            owner,
            batch,
            hash(batch),
            message,
            stamp(),
            stamp(),
          );
          this.db.run(
            'INSERT OR IGNORE INTO sms_batch_items VALUES(?,?,?)',
            batch,
            entry.id,
            tenant.id,
          );
        });
      } catch (error) {
        blocked = true;
        this.db.run(
          'INSERT OR IGNORE INTO sms_auto_attempts VALUES(?,?,?,?)',
          owner,
          tenant.id,
          job.day,
          'blocked',
        );
        this.db.run(
          'INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,?)',
          'sms-low:' + owner + ':' + job.day,
          owner,
          row.charge_id,
          'sms-insufficient',
          job.day,
          stamp(),
        );
      }
    }
    this.db.run(
      'UPDATE sms_auto_days SET status=? WHERE owner_id=? AND day=?',
      blocked ? 'insufficient_credits' : 'complete',
      owner,
      job.day,
    );
  }
  delivery(token, body) {
    if (!/^[a-f0-9]{64}$/.test(this.deliveryToken))
      throw fail('SMS delivery reports are not configured', 503);
    const digest = (v) => createHash('sha256').update(String(v)).digest();
    if (!timingSafeEqual(digest(token), digest(this.deliveryToken)))
      throw fail('Invalid report authorization', 403);
    const providerId = text(body.MsgFollowUpUniqueCode, 'Tracking reference', 200),
      number = phone('+' + String(body.number || ''));
    const row = this.db.one(
      "SELECT * FROM sms_usage WHERE provider_id=? AND recipient=? AND status='sent'",
      providerId,
      number,
    );
    if (!row) return { ok: true };
    if (!['Success', 'Failed'].includes(body.Status)) return { ok: true };
    if (!Number.isFinite(Date.parse(body.deliveryDate))) throw fail('Invalid report date');
    const status = body.Status === 'Success' ? 'delivered' : 'delivery_failed';
    this.db.run(
      "INSERT INTO sms_delivery VALUES(?,?,?) ON CONFLICT(usage_id) DO UPDATE SET status=CASE WHEN sms_delivery.status='delivered' THEN sms_delivery.status ELSE excluded.status END,reported_at=excluded.reported_at",
      row.id,
      status,
      body.deliveryDate,
    );
    return { ok: true }; // Accepted messages remain charged even if handset delivery later fails.
  }
}
