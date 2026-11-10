// Presentation only: never use a formatted label for ledger/date calculations.
export function displayDate(value, fallback = '—') {
  if (!value) return fallback;
  const raw = String(value);
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + 'T12:00:00+03:00' : raw);
  if (!Number.isFinite(parsed.getTime())) return fallback;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Kampala',
  }).format(parsed);
}

export function tenantStatus(rentals, day) {
  if (rentals.some((r) => r.start_date <= day && (!r.end_date || r.end_date > day)))
    return 'Current tenant';
  if (rentals.some((r) => r.start_date > day && (!r.end_date || r.end_date > r.start_date)))
    return 'Upcoming tenancy';
  return 'Past tenant';
}
