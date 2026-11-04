export const plans = Object.freeze([
  { name: 'Nyumba Free', unit_limit: 5, ad_free: false, offline_enabled: false, price: 'Free' },
  {
    name: 'Nyumba Plus',
    unit_limit: 100,
    ad_free: true,
    offline_enabled: true,
    price: 'To be announced',
  },
  {
    name: 'Nyumba Pro',
    unit_limit: null,
    ad_free: true,
    offline_enabled: true,
    price: 'To be announced',
  },
]);
const localDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
export function planAccess(db, owner, now = localDay()) {
  const row = db.one('SELECT * FROM landlord_subscriptions WHERE owner_id=?', owner);
  const grace = row
    ? new Date(Date.parse(row.end_date + 'T00:00:00Z') + row.grace_days * 86400000)
        .toISOString()
        .slice(0, 10)
    : '';
  const paid = row && row.plan !== 'Nyumba Free' && row.start_date <= now && grace > now;
  // Preserve the entitlement of already-active legacy subscription records.
  const name = paid
    ? row.plan === 'Nyumba Pro' || (!plans.some((p) => p.name === row.plan) && row.unit_limit > 100)
      ? 'Nyumba Pro'
      : 'Nyumba Plus'
    : 'Nyumba Free';
  const plan = plans.find((p) => p.name === name);
  const used = db.one(
    'SELECT COUNT(*) n FROM units u JOIN properties p ON p.id=u.property_id WHERE u.owner_id=? AND p.deleted_at IS NULL',
    owner,
  ).n;
  return {
    ...plan,
    units_used: used,
    units_remaining: plan.unit_limit === null ? null : Math.max(0, plan.unit_limit - used),
    over_limit: plan.unit_limit !== null && used > plan.unit_limit,
    ads_eligible: !plan.ad_free,
    ads_active: false,
    offline_enabled: plan.offline_enabled,
    offline_until: paid ? grace : null,
    subscription_end: paid ? row.end_date : null,
    in_grace: !!paid && row.end_date <= now,
    plans,
  };
}
export function assertUnitCapacity(db, owner) {
  const access = planAccess(db, owner);
  if (access.unit_limit !== null && access.units_used >= access.unit_limit)
    throw Object.assign(
      new Error(
        `${access.name} supports up to ${access.unit_limit} units. Choose ${access.unit_limit === 5 ? 'Nyumba Plus or Nyumba Pro' : 'Nyumba Pro'} before adding more units. Your existing records and receipts remain available.`,
      ),
      { status: 403 },
    );
}
