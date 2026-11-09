export const STORAGE_ALLOWANCES = {
  'Nyumba Free': 100 * 1024 ** 2,
  'Nyumba Plus': 1024 ** 3,
  'Nyumba Pro': 3 * 1024 ** 3,
  'Nyumba Lifetime': 3 * 1024 ** 3,
};
export const defaultBillingConfig = Object.freeze({
  plus_monthly: 15000,
  plus_annual: 150000,
  pro_monthly: 35000,
  pro_annual: 350000,
  founding_price: 300000,
  founding_limit: 30,
  maintenance_reserve_percent: 50,
  storage_allowances: STORAGE_ALLOWANCES,
  lifetime_standard_price: null,
  sms_packages: [
    { id: 'starter', name: 'Starter', credits: 20, price: 1000, active: true },
    { id: 'basic', name: 'Basic', credits: 50, price: 2500, active: true },
    { id: 'standard', name: 'Standard', credits: 100, price: 4500, active: true },
    { id: 'business', name: 'Business', credits: 250, price: 10000, active: true },
    { id: 'bulk', name: 'Bulk', credits: 500, price: 19000, active: true },
  ],
  advertisement: null,
});
export function billingConfig(db) {
  const saved = db?.one('SELECT settings FROM billing_config WHERE id=1');
  return {
    ...defaultBillingConfig,
    ...(saved ? JSON.parse(saved.settings) : {}),
    founding_limit: 30,
    founding_price: 300000,
  };
}
export function getPlans(db) {
  const c = billingConfig(db);
  return [
    {
      name: 'Nyumba Free',
      unit_limit: 5,
      ad_free: false,
      offline_enabled: false,
      tenant_portal: false,
      monthly_sms: 0,
      monthly_price: 0,
      annual_price: 0,
      price: 'UGX 0 · forever',
    },
    {
      name: 'Nyumba Plus',
      unit_limit: 100,
      ad_free: true,
      offline_enabled: true,
      tenant_portal: true,
      monthly_sms: 15,
      monthly_price: c.plus_monthly,
      annual_price: c.plus_annual,
      price: `UGX ${c.plus_monthly.toLocaleString('en-UG')} / month`,
    },
    {
      name: 'Nyumba Pro',
      unit_limit: null,
      ad_free: true,
      offline_enabled: true,
      tenant_portal: true,
      monthly_sms: 30,
      monthly_price: c.pro_monthly,
      annual_price: c.pro_annual,
      price: `UGX ${c.pro_monthly.toLocaleString('en-UG')} / month`,
    },
    {
      name: 'Nyumba Lifetime',
      unit_limit: null,
      ad_free: true,
      offline_enabled: true,
      tenant_portal: true,
      monthly_sms: 0,
      one_time_price: c.founding_price,
      price: `UGX ${c.founding_price.toLocaleString('en-UG')} · founding offer`,
    },
  ].map((p) => ({ ...p, storage_bytes: c.storage_allowances[p.name] }));
}
export const plans = getPlans();
const localDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
export function planAccess(db, owner, now = localDay()) {
  let row = db.one('SELECT * FROM landlord_subscriptions WHERE owner_id=?', owner);
  const purchases = db.all(
    "SELECT t.* FROM billing_transactions t JOIN billing_checkouts c ON c.id=t.checkout_id WHERE t.owner_id=? AND t.mode='live' AND t.status='paid' AND c.kind='subscription' ORDER BY t.period_start,t.created_at",
    owner,
  );
  const current = purchases.filter((p) => p.period_start <= now && p.period_end > now).at(-1);
  if (current) {
    let end = current.period_end;
    for (const p of purchases)
      if (p.package === current.package && p.period_start <= end && p.period_end > end)
        end = p.period_end;
    row = {
      plan: current.package,
      unit_limit: current.package === 'Nyumba Plus' ? 100 : 0,
      start_date: current.period_start,
      end_date: end,
      grace_days: 0,
    };
  }
  const license = db.one(
    "SELECT * FROM lifetime_licenses WHERE owner_id=? AND mode='live' AND status='active'",
    owner,
  );
  const grace = row
    ? new Date(Date.parse(row.end_date + 'T00:00:00Z') + row.grace_days * 86400000)
        .toISOString()
        .slice(0, 10)
    : '';
  const paid = !!(
    row &&
    row.plan !== 'Nyumba Free' &&
    row.plan !== 'Nyumba Lifetime' &&
    row.start_date <= now &&
    grace > now
  );
  const catalog = getPlans(db);
  const name = license
    ? 'Nyumba Lifetime'
    : paid
      ? row.plan === 'Nyumba Pro' ||
        (!catalog.some((p) => p.name === row.plan) && row.unit_limit > 100)
        ? 'Nyumba Pro'
        : 'Nyumba Plus'
      : 'Nyumba Free';
  const plan = catalog.find((p) => p.name === name);
  const used = db.one(
    'SELECT COUNT(*) n FROM units u JOIN properties p ON p.id=u.property_id WHERE u.owner_id=? AND p.deleted_at IS NULL AND p.archived=0 AND u.archived=0',
    owner,
  ).n;
  const ad = billingConfig(db).advertisement;
  return {
    ...plan,
    units_used: used,
    units_remaining: plan.unit_limit === null ? null : Math.max(0, plan.unit_limit - used),
    over_limit: plan.unit_limit !== null && used > plan.unit_limit,
    ads_eligible: !plan.ad_free,
    ads_active: !plan.ad_free && !!ad,
    advertisement: !plan.ad_free ? ad : null,
    offline_until: license ? null : paid ? grace : null,
    subscription_end: !license && paid ? row.end_date : null,
    sms_cycle_anchor: license
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(
          new Date(license.purchased_at),
        )
      : paid
        ? row.start_date
        : null,
    in_grace: !!(!license && paid && row.end_date <= now),
    status: license || paid ? 'active' : 'free',
    founding_customer: !!license?.founding,
    purchase_checkout: license?.checkout_id || null,
    plans: catalog,
  };
}
export function assertUnitCapacity(db, owner, additional = 1) {
  if (additional === 0) return;
  const access = planAccess(db, owner);
  if (access.unit_limit !== null && access.units_used + additional > access.unit_limit)
    throw Object.assign(
      new Error(
        `${access.name} supports up to ${access.unit_limit} active units. Choose ${access.unit_limit === 5 ? 'Nyumba Plus or Nyumba Pro' : 'Nyumba Pro'} before adding more units. Your existing records and receipts remain available.`,
      ),
      { status: 403 },
    );
}
