import { today, addMonths } from './ledger.mjs';
const dayAfter = (d) =>
  new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
export function dateSuggestions(ledger, owner, path, body = {}) {
  const result = [],
    now = today();
  const id = body.tenancy_id || path.match(/\/tenancies\/([\w-]+)/)?.[1];
  if (id) {
    const t = ledger.owned('tenancies', id, owner);
    if (path.endsWith('/end')) {
      const candidate = now > t.start_date ? now : dayAfter(t.start_date);
      if (!t.end_date || candidate <= t.end_date) result.push({ end_date: candidate });
    } else if (path.endsWith('/rates')) {
      const last = ledger.one(
        'SELECT MAX(period_end) end FROM charges WHERE owner_id=? AND tenancy_id=?',
        owner,
        id,
      )?.end;
      let candidate = t.billing_start;
      for (let i = 0; i < 1200 && (candidate < now || (last && candidate < last)); i++)
        candidate = addMonths(t.billing_start, (i + 1) * t.frequency);
      if (!t.end_date || candidate < t.end_date) result.push({ effective_date: candidate });
    } else if (path === '/api/deposits' && t.start_date <= now) {
      result.push({ event_date: now });
    } else if (path === '/api/opening-balances/settle' && t.start_date <= now) {
      result.push({ payment_date: now });
    } else if (path.includes('/payments')) {
      if (t.start_date <= now) {
        const hint = ledger.suggestRentPeriod(owner, id);
        let start = hint.previous_period_end || t.billing_start,
          end = hint.suggested_period_end;
        // For a tenancy ending on its payment date, suggest the final scheduled
        // period ending at the tenancy end rather than a new period after move-out.
        if (!hint.previous_period_end && t.end_date && t.end_date <= now) {
          const finalStart = addMonths(t.end_date, -t.frequency);
          if (
            finalStart >= t.start_date &&
            addMonths(finalStart, t.frequency) === t.end_date
          ) {
            start = finalStart;
            end = t.end_date;
          }
        }
        try {
          ledger.selectedPeriods(owner, t, start, end);
          result.push({ payment_date: now, period_start: start, period_end: end });
        } catch {
          const first = t.billing_start,
            firstEnd = addMonths(first, t.frequency);
          try {
            ledger.selectedPeriods(owner, t, first, firstEnd);
            result.push({ payment_date: now, period_start: first, period_end: firstEnd });
          } catch {}
        }
      }
    }
  } else if (path.includes('/reports')) result.push({ from: now.slice(0, 4) + '-01-01', to: now });
  else if (path === '/api/tenancies' && body.unit_id) {
    ledger.owned('units', body.unit_id, owner);
    const candidates = [
      now,
      ...ledger
        .all(
          'SELECT end_date FROM tenancies WHERE owner_id=? AND unit_id=? AND cancelled_at IS NULL AND end_date IS NOT NULL ORDER BY end_date',
          owner,
          body.unit_id,
        )
        .map((t) => t.end_date),
    ];
    for (const start of candidates) {
      if (
        !ledger.one(
          "SELECT id FROM tenancies WHERE owner_id=? AND unit_id=? AND cancelled_at IS NULL AND COALESCE(end_date,'9999-12-31')>?",
          owner,
          body.unit_id,
          start,
        )
      ) {
        result.push({ start_date: start, billing_start: start });
        break;
      }
    }
  }
  return result;
}
