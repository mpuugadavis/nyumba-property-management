import { randomUUID } from 'node:crypto';
import { date, text, today, hash } from './ledger.mjs';
import { plans, planAccess } from './plan-policy.mjs';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export function subscriptionState(row, now = today()) {
  if (!row) return 'unassigned';
  if (row.plan === 'Nyumba Free') return 'active';
  if (row.start_date > now) return 'scheduled';
  if (row.end_date > now) return row.plan === 'Trial' ? 'trial' : 'active';
  const graceEnd = new Date(Date.parse(row.end_date + 'T00:00:00Z') + row.grace_days * 86400000)
    .toISOString()
    .slice(0, 10);
  return graceEnd > now ? 'grace' : 'expired';
}
export class Subscriptions {
  constructor(ledger, admin) {
    this.db = ledger;
    this.admin = admin;
  }
  list(session, query) {
    this.admin.requireVerified(session);
    const directory = this.admin.landlords(session, query);
    return {
      ...directory,
      items: directory.items.map((owner) => {
        const row = this.db.one('SELECT * FROM landlord_subscriptions WHERE owner_id=?', owner.id);
        const entitlement = planAccess(this.db, owner.id);
        return {
          owner_id: owner.id,
          name: owner.name,
          email: owner.email,
          ...row,
          entitlement,
          unit_count: entitlement.units_used,
          subscription_status:
            entitlement.name === 'Nyumba Lifetime' || entitlement.subscription_end
              ? entitlement.in_grace
                ? 'grace'
                : 'active'
              : row
                ? subscriptionState(row)
                : 'active',
          events: this.db.all(
            'SELECT id,amount,paid_on,details,created_at FROM subscription_events WHERE owner_id=? ORDER BY created_at DESC,id LIMIT 10',
            owner.id,
          ),
        };
      }),
      fees_received_this_month: this.db.one(
        'SELECT COALESCE(SUM(amount),0) n FROM subscription_events WHERE paid_on>=? AND paid_on<=?',
        today().slice(0, 7) + '-01',
        today(),
      ).n,
    };
  }
  async update(session, owner, body, ip) {
    await this.admin.requirePassword(session, body.password, ip);
    const target = this.db.one('SELECT id FROM landlords WHERE id=?', owner);
    if (!target || this.admin.isAdmin(owner)) throw fail('Select a landlord account', 404);
    const plan = text(body.plan, 'Plan', 60),
      unit_limit = plans.find((p) => p.name === plan)?.unit_limit ?? 0,
      start_date = date(body.start_date || today()),
      end_date = date(plan === 'Nyumba Free' ? '9999-12-31' : body.end_date),
      grace_days = Number(body.grace_days ?? 7),
      amount = Number(body.amount || 0),
      reason = text(body.reason, 'Reason', 500),
      key = text(body.request_key, 'Request key', 100);
    if (!plans.some((p) => p.name === plan && p.name !== 'Nyumba Lifetime'))
      throw fail('Choose Nyumba Free, Nyumba Plus or Nyumba Pro');
    if (
      plan !== 'Nyumba Free' &&
      (end_date <= start_date || Date.parse(end_date) - Date.parse(start_date) > 3650 * 86400000)
    )
      throw fail('Subscription end must be after start and within ten years');
    if (!Number.isInteger(grace_days) || grace_days < 0 || grace_days > 90)
      throw fail('Grace period must be between 0 and 90 days');
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1e12)
      throw fail('Fee must be a non-negative whole UGX amount');
    if (plan === 'Nyumba Free' && amount) throw fail('Nyumba Free has no subscription fee');
    const paid_on = amount ? date(body.paid_on) : null;
    if (paid_on && paid_on > today())
      throw fail('A received fee cannot have a future payment date');
    const details = {
        plan,
        unit_limit,
        start_date,
        end_date,
        grace_days,
        reason,
        reference: String(body.reference || '').slice(0, 200),
      },
      fingerprint = hash(JSON.stringify({ owner, details, amount, paid_on }));
    return this.db.transaction(() => {
      this.admin.requireVerified(session);
      const old = this.db.one(
        'SELECT id,payload_hash FROM subscription_events WHERE owner_id=? AND request_key=?',
        owner,
        key,
      );
      if (old) {
        if (old.payload_hash !== fingerprint)
          throw fail('Request key was used for different subscription details', 409);
        return { ok: true, replayed: true };
      }
      if (planAccess(this.db, owner).name === 'Nyumba Lifetime')
        throw fail(
          'Lifetime is managed through verified purchases, not recurring subscription changes',
          409,
        );
      const now = new Date().toISOString(),
        id = randomUUID();
      this.db.run(
        'INSERT INTO landlord_subscriptions VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET plan=excluded.plan,unit_limit=excluded.unit_limit,start_date=excluded.start_date,end_date=excluded.end_date,grace_days=excluded.grace_days,updated_at=excluded.updated_at',
        owner,
        plan,
        unit_limit,
        start_date,
        end_date,
        grace_days,
        now,
      );
      this.db.run(
        'INSERT INTO subscription_events VALUES(?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        session.owner_id,
        amount,
        paid_on,
        JSON.stringify(details),
        key,
        fingerprint,
        now,
      );
      this.db.audit(session.owner_id, 'admin.subscription_updated', owner, {
        ...details,
        amount,
        paid_on,
      });
      return { ok: true, id };
    });
  }
}
