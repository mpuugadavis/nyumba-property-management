export function displayDate(value?: string | null, fallback?: string): string;
export function tenantStatus(
  rentals: Array<{ start_date: string; end_date?: string | null }>,
  day: string,
): 'Current tenant' | 'Upcoming tenancy' | 'Past tenant';
