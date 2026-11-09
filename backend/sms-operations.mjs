import { today } from './ledger.mjs';
import { billingConfig, planAccess } from './plan-policy.mjs';

// Demand and margins are estimates, never instructions to transfer money.
export async function smsOperations(db, billing, { isAdmin, isSuspended }, rate = 35) {
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100000)
    throw Object.assign(new Error('Enter an estimated SMS cost above zero, up to UGX 100,000.'), {
      status: 400,
    });
  const now = today();
  let landlords = 0,
    active = 0,
    monthly = 0,
    remaining = 0,
    purchased = 0,
    reserved = 0;
  const plans = {};
  const owners = new Set();
  for (const row of db.all('SELECT id FROM landlords')) {
    if (isAdmin(row.id)) continue;
    owners.add(row.id);
    landlords++;
    const balance = billing.smsBalance(row.id),
      suspended = isSuspended(row.id);
    // Purchased commitments remain intact even while a landlord is suspended.
    purchased += balance.purchased_balance;
    reserved += balance.reserved;
    if (suspended) continue;
    active++;
    const access = planAccess(db, row.id);
    plans[access.name] = (plans[access.name] || 0) + 1;
    monthly += balance.monthly_allowance;
    remaining += balance.included_remaining;
  }
  const since = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const recent = db
    .all(
      `SELECT u.owner_id,u.status,u.created_at,COALESCE(s.included,u.included)+COALESCE(s.purchased,u.purchased) segments
    FROM sms_usage u LEFT JOIN sms_segments s ON s.usage_id=u.id WHERE u.created_at>=?`,
      since(30),
    )
    .filter((u) => owners.has(u.owner_id));
  const accepted30 = recent
    .filter((u) => u.status === 'sent')
    .reduce((sum, u) => sum + u.segments, 0);
  const accepted7 = recent
    .filter((u) => u.status === 'sent' && u.created_at >= since(7))
    .reduce((sum, u) => sum + u.segments, 0);
  const forecast = Math.max(accepted30, Math.ceil((accepted7 * 30) / 7));
  const pendingPurchased = db.one(`SELECT COALESCE(SUM(COALESCE(s.purchased,u.purchased)),0) n
    FROM sms_usage u LEFT JOIN sms_segments s ON s.usage_id=u.id WHERE u.status NOT IN ('sent','failed')`).n;
  const base = Math.max(monthly, forecast) + purchased + pendingPurchased,
    target = Math.ceil(base * 1.2);
  const tenants = db.one(
    `SELECT COUNT(DISTINCT t.tenant_id) n FROM tenancies t
    WHERE t.start_date<=? AND (t.end_date IS NULL OR t.end_date>?)
    AND NOT EXISTS(SELECT 1 FROM system_administrators a WHERE a.owner_id=t.owner_id)`,
    now,
    now,
  ).n;
  const sales = db.one(`SELECT COALESCE(SUM(t.amount),0) revenue,COALESCE(SUM(c.credits),0) credits
    FROM sms_credits c JOIN billing_transactions t ON t.id=c.transaction_id
    WHERE c.mode='live' AND t.status='paid'`);
  let wallet = { status: 'not_configured' };
  if (billing.smsProvider?.balance) {
    // Limit repeated dashboard refreshes to one supplier lookup per minute.
    const cached = billing.smsWalletCache;
    if (cached && cached.until > Date.now()) wallet = cached.value;
    else {
      try {
        wallet = await billing.smsProvider.balance();
      } catch {
        wallet = { status: 'unavailable' };
      }
      billing.smsWalletCache = { until: Date.now() + 60000, value: wallet };
    }
  }
  return {
    generated_at: new Date().toISOString(),
    landlords,
    active_landlords: active,
    current_tenants: tenants,
    plans,
    monthly_allowance: monthly,
    monthly_remaining: remaining,
    purchased_remaining: purchased,
    reserved,
    accepted_last30: accepted30,
    accepted_last7: accepted7,
    forecast_next30: forecast,
    capacity_target: target,
    buffer_percent: 20,
    estimated_unit_cost: rate,
    estimated_wallet_budget: Math.ceil(target * rate),
    wallet,
    payments_connected: !!billing.paymentProvider,
    automatic_supplier_funding: false,
    lifetime: {
      ...billing.allocation('live'),
      revenue: db.one(
        "SELECT COALESCE(SUM(t.amount),0) n FROM billing_transactions t JOIN billing_checkouts c ON c.id=t.checkout_id WHERE t.mode='live' AND t.status='paid' AND c.kind='lifetime'",
      ).n,
      reserve_percent: billingConfig(db).maintenance_reserve_percent,
    },
    provider_costs: db.one(
      'SELECT COUNT(*) recorded,COALESCE(SUM(amount),0) units FROM sms_provider_costs',
    ),
    verified_topup_revenue: sales.revenue,
    verified_topup_credits: sales.credits,
    estimated_sales_margin: sales.revenue - sales.credits * rate,
    packages: billingConfig(db)
      .sms_packages.filter((p) => p.active)
      .map((p) => ({
        ...p,
        estimated_supplier_cost: p.credits * rate,
        estimated_margin: p.price - p.credits * rate,
      })),
  };
}
