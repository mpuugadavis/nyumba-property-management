import { hash } from './ledger.mjs';
import { planAccess } from './plan-policy.mjs';
const fail = (message, status = 409) => Object.assign(new Error(message), { status });
export class OfflineRecords {
  constructor(db, business, portal, lifecycle) {
    Object.assign(this, { db, business, portal, lifecycle });
  }
  unitContext(owner, id) {
    const unit = this.db.owned('units', id, owner);
    return hash(
      JSON.stringify({ unit, property: this.db.owned('properties', unit.property_id, owner) }),
    );
  }
  requirePlan(owner) {
    if (!planAccess(this.db, owner).offline_enabled)
      throw fail(
        'Offline syncing requires an active Nyumba Plus or Nyumba Pro plan. Your pending entries remain on this device.',
        403,
      );
  }
  context(owner, id) {
    const rental = this.db.owned('tenancies', id, owner);
    return hash(
      JSON.stringify({
        rental,
        rates: this.db.all(
          'SELECT * FROM rent_rates WHERE owner_id=? AND tenancy_id=? ORDER BY id',
          owner,
          id,
        ),
        payments: this.db.all(
          'SELECT * FROM payments WHERE owner_id=? AND tenancy_id=? ORDER BY id',
          owner,
          id,
        ),
        deposits: this.db.all(
          'SELECT e.*,d.deleted_at FROM deposit_events e LEFT JOIN deposit_deletions d ON d.event_id=e.id WHERE e.owner_id=? AND e.tenancy_id=? ORDER BY e.id',
          owner,
          id,
        ),
        lifecycle: this.lifecycle.state(owner, rental.tenant_id),
      }),
    );
  }
  bootstrap(owner) {
    this.requirePlan(owner);
    const portfolio = this.db.portfolio(owner);
    portfolio.tenants = portfolio.tenants.map((t) => ({
      ...t,
      lifecycle: this.lifecycle.state(owner, t.id),
    }));
    return {
      owner_id:owner,
      portfolio,
      rent_contexts: Object.fromEntries(
        portfolio.tenancies
          .filter((t) => !t.cancelled_at)
          .map((t) => [t.id, this.db.suggestRentPeriod(owner, t.id)]),
      ),
      unit_contexts: Object.fromEntries(
        portfolio.units.map((u) => [u.id, this.unitContext(owner, u.id)]),
      ),
      contexts: Object.fromEntries(
        portfolio.tenancies.map((t) => [t.id, this.context(owner, t.id)]),
      ),
      captured_at: new Date().toISOString(),
    };
  }
  apply(owner, command) {
    if(command?.owner_id && command.owner_id!==owner)throw fail('Sign in to the original landlord account before syncing this workspace.',403);
    if (!command || !/^[a-f0-9-]{36}$/.test(command.id || ''))
      throw fail('Invalid offline entry identity', 400);
    const fingerprint = hash(JSON.stringify(command));
    return this.db.transaction(() => {
      const saved = this.db.one(
        'SELECT payload_hash,result FROM offline_operations WHERE owner_id=? AND command_id=?',
        owner,
        command.id,
      );
      if (saved) {
        if (saved.payload_hash !== fingerprint)
          throw Object.assign(
            fail(
              'This offline entry was already synced with different details. Keep this entry and check the original online record before making a correction.',
            ),
            { code: 'offline_payload_changed' },
          );
        return { ...JSON.parse(saved.result), replayed: true };
      }
      this.requirePlan(owner);
      const allowed = {
        properties: [
          'name',
          'address',
          'district',
          'type',
          'single_rent',
          'double_rent',
          'house_rent',
          'commercial_rent',
        ],
        units: ['property_id', 'number', 'rent', 'unit_type'],
        tenants: [
          'name',
          'phone',
          'unit_id',
          'start_date',
          'emergency_name',
          'emergency_phone',
          'notes',
        ],
      };
      if (!Object.hasOwn(allowed, command.kind) && !['rent', 'deposit'].includes(command.kind))
        throw fail('This activity needs an online connection', 400);
      const source = command.body;
      if (!source || typeof source !== 'object' || Array.isArray(source))
        throw fail('Invalid offline entry', 400);
      const fields =
        allowed[command.kind] ||
        (command.kind === 'rent'
          ? ['tenancy_id', 'amount', 'payment_date', 'notes']
          : ['tenancy_id', 'amount', 'event_date', 'notes', 'kind']);
      const body = Object.fromEntries(
        fields
          .filter((k) => source[k] !== undefined && source[k] !== '')
          .map((k) => [k, source[k]]),
      );
      for (const key of ['property_id', 'unit_id', 'tenant_id', 'tenancy_id']) {
        if (typeof body[key] !== 'string' || !body[key].startsWith('local:')) continue;
        const match = /^local:([a-f0-9-]{36}):(id|tenancy_id)$/.exec(body[key]);
        const previous =
          match &&
          this.db.one(
            'SELECT result FROM offline_operations WHERE owner_id=? AND command_id=?',
            owner,
            match[1],
          );
        const value = previous && JSON.parse(previous.result).record?.[match[2]];
        if (!value) throw fail('Sync the earlier property, room or tenant entry first');
        body[key] = value;
      }
      let record;
      if (command.kind === 'rent' || command.kind === 'deposit') {
        const rental = this.db.owned('tenancies', body.tenancy_id, owner);
        if (rental.cancelled_at || this.lifecycle.state(owner, rental.tenant_id) !== 'active')
          throw fail(
            'This tenant or room assignment is no longer active. Review this entry online.',
          );
        let expected = command.expected;
        if (expected && typeof expected === 'object' && expected.after) {
          const prior = this.db.one(
            'SELECT result FROM offline_operations WHERE owner_id=? AND command_id=?',
            owner,
            expected.after,
          );
          const result = prior && JSON.parse(prior.result);
          if (result?.tenancy_id !== rental.id)
            throw fail('The earlier offline entry belongs to a different room assignment');
          expected = result.context;
        }
        if (typeof expected !== 'string' || expected !== this.context(owner, rental.id))
          throw fail(
            'The tenant’s rent, room or financial records changed since this device last refreshed. Review the latest details before syncing this entry.',
          );
        if (command.kind === 'rent') {
          const receipt = this.portal.ensureFirst(
            owner,
            this.db.pay(owner, {
              ...body,
              amount: Number(body.amount),
              auto_period: true,
              request_key: 'offline-' + command.id,
            }),
          );
          record = Object.fromEntries(
            ['id', 'number', 'amount', 'period_start', 'period_end', 'remaining'].map((k) => [
              k,
              receipt[k],
            ]),
          );
        } else
          record = this.business.recordDeposit(owner, {
            ...body,
            amount: Number(body.amount),
            request_key: 'offline-' + command.id,
          });
      } else {
        if (command.kind === 'units') body.rent = Number(body.rent);
        if (command.kind === 'tenants' && body.unit_id) {
          let expected = command.expected;
          if (expected?.unit_after) {
            const prior = this.db.one(
              'SELECT result FROM offline_operations WHERE owner_id=? AND command_id=?',
              owner,
              expected.unit_after,
            );
            const result = prior && JSON.parse(prior.result);
            expected = result?.unit_id === body.unit_id ? result.unit_context : null;
          }
          if (typeof expected !== 'string' || expected !== this.unitContext(owner, body.unit_id))
            throw fail(
              'This room’s details changed while the device was offline. Review the current room and rent before assigning the tenant.',
            );
        }
        record = this.db.create(owner, command.kind, body);
      }
      const tenancy = body.tenancy_id || record.tenancy_id;
      const result = {
        ok: true,
        record,
        tenancy_id: tenancy || null,
        context: tenancy ? this.context(owner, tenancy) : null,
        ...(command.kind === 'units'
          ? { unit_id: record.id, unit_context: this.unitContext(owner, record.id) }
          : {}),
      };
      this.db.run(
        'INSERT INTO offline_operations VALUES(?,?,?,?,?)',
        owner,
        command.id,
        fingerprint,
        JSON.stringify(result),
        new Date().toISOString(),
      );
      this.db.audit(owner, 'offline.synced', command.id, {
        kind: command.kind,
        record_id: record.id,
      });
      return result;
    });
  }
}
