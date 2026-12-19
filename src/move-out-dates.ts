export function moveOutDates(
  item: { start_date: string; end_date?: string | null },
  today: string,
) {
  // End dates are exclusive. A tenant who started before today can move out today,
  // which makes the unit available immediately. A same-day start/end remains invalid,
  // so a tenancy that starts today must end tomorrow or later.
  const min = item.start_date < today ? today : (() => {
    const next = new Date(item.start_date + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString().slice(0, 10);
  })();
  const max = item.end_date || undefined;
  const candidate = today < min ? min : today;
  return { min, max, suggested: max && candidate > max ? max : candidate };
}
