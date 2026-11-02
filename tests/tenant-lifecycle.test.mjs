import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, today, addMonths } from '../backend/ledger.mjs';
import { createApp } from '../backend/server.mjs';
import { TenantLifecycle } from '../backend/tenant-lifecycle.mjs';
import { dateSuggestions } from '../backend/date-suggestions.mjs';
test('tenant archival is reversible; personal removal requires an owner/session/tenant-bound one-time email code', async () => {
  const db = new Ledger(),
    mail = [];
  const server = createApp(db, null, { sendMail: async (m) => mail.push(m) }),
    a = server.accounts;
  const make = async (email) => {
    const r = await a.register(
      { name: 'Owner', email, phone: '+256700000001', password: 'Lifecycle test password 2026' },
      email,
    );
    return a.session(a.cookie(r.token));
  };
  const owner = await make('owner@nyumba.test'),
    other = await make('other@nyumba.test');
  const tenant = db.create(owner.owner_id, 'tenants', {
    name: 'Private Tenant',
    phone: '+256700000002',
  }).id;
  const second = db.create(owner.owner_id, 'tenants', {
    name: 'Another Tenant',
    phone: '+256700000003',
  }).id;
  const lifecycle = new TenantLifecycle(db, a, { delete: async () => {} });
  assert.throws(() => lifecycle.archive(other.owner_id, tenant));
  lifecycle.archive(owner.owner_id, tenant);
  assert.equal(db.owned('tenants', tenant, owner.owner_id).name, 'Private Tenant');
  lifecycle.restore(owner.owner_id, tenant);
  assert.equal(lifecycle.state(owner.owner_id, tenant), 'active');
  lifecycle.archive(owner.owner_id, tenant);
  await lifecycle.request(owner, tenant, 'owner');
  const code = mail[0].text.match(/\b\d{8}\b/)[0];
  const otherSession = { ...owner, tokenHash: 'different' };
  await assert.rejects(lifecycle.confirm(otherSession, tenant, code, 'owner'), /new confirmation/);
  await assert.rejects(lifecycle.confirm(owner, tenant, '00000000', 'owner'), /incorrect/);
  await lifecycle.confirm(owner, tenant, code, 'owner');
  assert.equal(db.owned('tenants', tenant, owner.owner_id).name, 'Removed tenant');
  assert.equal(db.owned('tenants', second, owner.owner_id).name, 'Another Tenant');
  assert.throws(() => lifecycle.restore(owner.owner_id, tenant), /Only an archived/);
  await assert.rejects(lifecycle.confirm(owner, tenant, code, 'owner'));
  db.db.close();
});
test('active assignments prevent tenant archival and activity date suggestions obey tenancy boundaries', async () => {
  const db = new Ledger();
  const server = createApp(db);
  const r = await server.accounts.register(
    {
      name: 'Owner',
      email: 'dates@nyumba.test',
      phone: '+256700000001',
      password: 'Lifecycle test password 2026',
    },
    'dates',
  );
  const owner = r.profile.id;
  const property = db.create(owner, 'properties', {
    name: 'Court',
    address: 'Kampala',
    district: 'Kampala',
  }).id;
  const unit = db.create(owner, 'units', { property_id: property, number: '001', rent: 60000 }).id;
  const tenant = db.create(owner, 'tenants', { name: 'Tenant', phone: '+256700000002' }).id;
  const start = addMonths(today(), -1);
  const tenancy = db.create(owner, 'tenancies', {
    tenant_id: tenant,
    unit_id: unit,
    start_date: start,
    billing_start: start,
    rent: 60000,
    frequency: 1,
  }).id;
  const lifecycle = new TenantLifecycle(db, server.accounts, {});
  assert.throws(() => lifecycle.archive(owner, tenant), /End the tenant/);
  const move = dateSuggestions(db, owner, `/api/tenancies/${tenancy}/end`, {});
  assert.equal(move[0].end_date, today());
  const dates = dateSuggestions(db, owner, '/api/payments/preview', { tenancy_id: tenancy });
  assert.ok(dates[0].period_end > dates[0].period_start);
  db.selectedPeriods(
    owner,
    db.owned('tenancies', tenancy, owner),
    dates[0].period_start,
    dates[0].period_end,
  );
  const scheduledEnd = addMonths(today(), 1);
  db.endTenancy(owner, tenancy, scheduledEnd);
  assert.throws(() => lifecycle.archive(owner, tenant), /End the tenant/);
  assert.throws(() => db.endTenancy(owner, tenancy, addMonths(today(), 2)), /already set/);
  db.endTenancy(owner, tenancy, today());
  lifecycle.archive(owner, tenant);
  assert.equal(lifecycle.state(owner, tenant), 'archived');
  db.db.close();
});
