export function moveOutDates(
  item: { start_date: string; end_date?: string | null },
  today: string,
) {
  const next = new Date(item.start_date + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  const min = next.toISOString().slice(0, 10);
  const max = item.end_date || undefined;
  const candidate = today < min ? min : today;
  return { min, max, suggested: max && candidate > max ? max : candidate };
}
