import { planAccess, billingConfig, STORAGE_ALLOWANCES } from './plan-policy.mjs';
export { STORAGE_ALLOWANCES };
export const R2_FREE_BYTES = 10 * 1000 ** 3;
export function storageUsage(db, owner, provider = 'unconfigured') {
  const access = planAccess(db, owner),
    allocation =
      billingConfig(db).storage_allowances?.[access.name] ?? STORAGE_ALLOWANCES[access.name];
  const usage = db.one(
    "SELECT COALESCE(SUM(CASE WHEN status IN ('active','deletion_pending') THEN size ELSE 0 END),0) used,COALESCE(SUM(CASE WHEN status='uploading' THEN size ELSE 0 END),0) reserved FROM tenant_documents WHERE owner_id=?",
    owner,
  );
  const used = usage.used,
    reserved = usage.reserved;
  return {
    plan: access.name,
    allocated: allocation,
    used,
    reserved,
    remaining: Math.max(0, allocation - used - reserved),
    percent: allocation ? Math.floor((used / allocation) * 100) : 100,
    provider,
    warning:
      used >= allocation
        ? 'full'
        : used >= allocation * 0.95
          ? 'critical'
          : used >= allocation * 0.8
            ? 'low'
            : null,
  };
}
export function adminStorage(db, isAdmin, provider) {
  const owners = db
    .all('SELECT id,name FROM landlords')
    .filter((o) => !isAdmin(o.id))
    .map((o) => ({ ...o, ...storageUsage(db, o.id, provider) }));
  const actual = db.one(
    "SELECT COALESCE(SUM(size),0) n FROM tenant_documents WHERE status IN ('active','deletion_pending') AND substr(object_key,1,3)='r2/'",
  ).n;
  const legacy = db.one(
    "SELECT COALESCE(SUM(size),0) n FROM tenant_documents WHERE status IN ('active','deletion_pending') AND substr(object_key,1,3)!='r2/'",
  ).n;
  const day = new Date().toISOString().slice(0, 10);
  db.run(
    'INSERT INTO storage_samples VALUES(?,?) ON CONFLICT(day) DO UPDATE SET bytes=MAX(bytes,excluded.bytes)',
    day,
    actual,
  );
  return {
    provider,
    actual_r2_bytes: actual,
    legacy_bytes: legacy,
    free_shared_bytes: R2_FREE_BYTES,
    remaining_free_estimate: Math.max(0, R2_FREE_BYTES - actual),
    allocated: owners.reduce((s, o) => s + o.allocated, 0),
    owners: owners.sort((a, b) => b.used - a.used),
    by_plan: Object.entries(STORAGE_ALLOWANCES).map(([name]) => ({
      name,
      allocated: owners.filter((o) => o.plan === name).reduce((s, o) => s + o.allocated, 0),
      used: owners.filter((o) => o.plan === name).reduce((s, o) => s + o.used, 0),
    })),
    daily_peaks: db.all('SELECT * FROM storage_samples ORDER BY day DESC LIMIT 31'),
    estimated_storage_usd_month: Math.max(0, actual / 1000 ** 3 - 10) * 0.015,
    measurement:
      'Nyumba metadata; other account buckets and billable monthly GB-month are not measured here',
  };
}
