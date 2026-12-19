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
test('active assignments end during tenant archival and date suggestions obey tenancy boundaries', async () => {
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
  assert.throws(() => db.endTenancy(owner, tenancy, addMonths(today(), 2)), /already set/);
  lifecycle.archive(owner, tenant);
  assert.equal(db.owned('tenancies', tenancy, owner).end_date, today());
  assert.equal(lifecycle.state(owner, tenant), 'archived');
  db.db.close();
});

test('repairs an orphaned tenancy left by an archived tenant before reassignment', () => {
  const db = new Ledger();
  const owner = 'repair-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)", owner, 'repair@example.test', 'Owner', '+256700000001', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', { name: 'Repair Court', address: 'Kampala', district: 'Kampala' }).id;
  const unit = db.create(owner, 'units', { property_id: property, number: 'SA003', rent: 60000 }).id;
  const oldTenant = db.create(owner, 'tenants', { name: 'Old Tenant', phone: '+256700000002' }).id;
  const oldStart = addMonths(today(), -1);
  const oldTenancy = db.create(owner, 'tenancies', { tenant_id: oldTenant, unit_id: unit, start_date: oldStart, billing_start: oldStart, rent: 60000, frequency: 1 }).id;
  db.run('INSERT INTO tenant_lifecycle(tenant_id,owner_id,state,archived_at,portal_until) VALUES (?,?,?,?,?)', oldTenant, owner, 'archived', today(), addMonths(today(), 3));

  const server = createApp(db);
  new TenantLifecycle(db, server.accounts, {});

  assert.equal(db.owned('tenancies', oldTenancy, owner).end_date, today());

  const replacement = db.create(owner, 'tenants', { name: 'New Tenant', phone: '+256700000003' }).id;
  assert.doesNotThrow(() => db.create(owner, 'tenancies', { tenant_id: replacement, unit_id: unit, start_date: today(), billing_start: today(), rent: 60000, frequency: 1 }));
  db.db.close();
});

test('preserves historical move-in dates and permits an exact tenancy handoff date', () => {
  const db = new Ledger();
  const owner = 'date-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)",
    owner, 'date@example.test', 'Owner', '+256700000010', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', {
    name: 'Date Court', address: 'Kampala', district: 'Kampala',
  }).id;
  const unit = db.create(owner, 'units', {
    property_id: property, number: 'D001', rent: 60000,
  }).id;

  const first = db.create(owner, 'tenants', {
    name: 'Historical Tenant', phone: '+256700000011',
    unit_id: unit, start_date: '2026-10-01',
  });
  const firstTenancy = db.owned('tenancies', first.tenancy_id, owner);
  assert.equal(firstTenancy.start_date, '2026-10-01');
  assert.equal(firstTenancy.billing_start, '2026-10-01');

  db.endTenancy(owner, first.tenancy_id, '2026-12-19');

  const second = db.create(owner, 'tenants', {
    name: 'Replacement Tenant', phone: '+256700000012',
    unit_id: unit, start_date: '2026-12-19',
  });
  const secondTenancy = db.owned('tenancies', second.tenancy_id, owner);
  assert.equal(secondTenancy.start_date, '2026-12-19');
  assert.equal(db.owned('tenancies', first.tenancy_id, owner).end_date, '2026-12-19');

  db.db.close();
});


test('date suggestions ignore cancelled assignments and tenancy end dates are validated', () => {
  const db = new Ledger();
  const owner = 'date-validation-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)",
    owner, 'date-validation@example.test', 'Owner', '+256700000020', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', {
    name: 'Validation Court', address: 'Kampala', district: 'Kampala',
  }).id;
  const unit = db.create(owner, 'units', {
    property_id: property, number: 'V001', rent: 60000,
  }).id;
  const oldTenant = db.create(owner, 'tenants', {
    name: 'Cancelled Tenant', phone: '+256700000021',
  }).id;
  const oldTenancy = db.create(owner, 'tenancies', {
    tenant_id: oldTenant, unit_id: unit, start_date: '2026-01-01',
    end_date: '2026-02-01', billing_start: '2026-01-01', rent: 60000, frequency: 1,
  }).id;
  db.run('UPDATE tenancies SET cancelled_at=? WHERE id=?', new Date().toISOString(), oldTenancy);

  const suggestions = dateSuggestions(db, owner, '/api/tenancies', { unit_id: unit });
  assert.equal(suggestions[0].start_date, today());

  const tenant = db.create(owner, 'tenants', {
    name: 'New Tenant', phone: '+256700000022',
  }).id;
  assert.throws(
    () => db.create(owner, 'tenancies', {
      tenant_id: tenant, unit_id: unit, start_date: today(), end_date: today(),
      billing_start: today(), rent: 60000, frequency: 1,
    }),
    /Tenancy end date must be after move-in date/,
  );
  db.db.close();
});


test('immediately releases a unit when the previous tenant is archived or missing', () => {
  const db = new Ledger();
  const owner = 'instant-release-owner';
  db.run("INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES (?,?,?,?,?,?)",
    owner, 'instant-release@example.test', 'Owner', '+256700000030', 'hash', new Date().toISOString());
  const property = db.create(owner, 'properties', {
    name: 'Instant Court', address: 'Kampala', district: 'Kampala',
  }).id;
  const unit = db.create(owner, 'units', {
    property_id: property, number: 'IR001', rent: 60000,
  }).id;
  const oldTenant = db.create(owner, 'tenants', {
    name: 'Previous Tenant', phone: '+256700000031',
  }).id;
  const oldStart = addMonths(today(), -2);
  const oldTenancy = db.create(owner, 'tenancies', {
    tenant_id: oldTenant, unit_id: unit, start_date: oldStart,
    billing_start: oldStart, rent: 60000, frequency: 1,
  }).id;
  db.run('INSERT INTO tenant_lifecycle(tenant_id,owner_id,state,archived_at,portal_until) VALUES (?,?,?,?,?)',
    oldTenant, owner, 'archived', today(), addMonths(today(), 3));

  const replacement = db.create(owner, 'tenants', {
    name: 'Replacement Tenant', phone: '+256700000032',
  }).id;
  assert.doesNotThrow(() => db.create(owner, 'tenancies', {
    tenant_id: replacement, unit_id: unit, start_date: today(),
    billing_start: today(), rent: 60000, frequency: 1,
  }));
  assert.equal(db.owned('tenancies', oldTenancy, owner).end_date, today());

  const missingTenant = db.create(owner, 'tenants', {
    name: 'Deleted Tenant', phone: '+256700000033',
  }).id;
  const secondUnit = db.create(owner, 'units', {
    property_id: property, number: 'IR002', rent: 60000,
  }).id;
  const secondOld = db.create(owner, 'tenancies', {
    tenant_id: missingTenant, unit_id: secondUnit, start_date: oldStart,
    billing_start: oldStart, rent: 60000, frequency: 1,
  }).id;
  db.run('DELETE FROM tenants WHERE id=?', missingTenant);
  const secondReplacement = db.create(owner, 'tenants', {
    name: 'Second Replacement', phone: '+256700000034',
  }).id;
  assert.doesNotThrow(() => db.create(owner, 'tenancies', {
    tenant_id: secondReplacement, unit_id: secondUnit, start_date: today(),
    billing_start: today(), rent: 60000, frequency: 1,
  }));
  assert.equal(db.owned('tenancies', secondOld, owner).end_date, today());
  db.db.close();
});

test('move-out date is today for an existing tenancy, but not for a same-day tenancy', async () => {
  const { moveOutDates } = await import('../src/move-out-dates.ts');
  assert.equal(moveOutDates({ start_date: addMonths(today(), -1) }, today()).min, today());
  const next = new Date(today() + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
  assert.equal(moveOutDates({ start_date: today() }, today()).min, next.toISOString().slice(0, 10));
});
