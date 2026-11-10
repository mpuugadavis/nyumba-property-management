import test from 'node:test';
import assert from 'node:assert/strict';
import { displayDate, tenantStatus } from '../shared/display.mjs';

test('display dates retain the Kampala calendar day at month/year boundaries', () => {
  assert.equal(displayDate('2026-12-31'), '31 Dec 2026');
  assert.equal(displayDate('2026-12-31T22:30:00Z'), '1 Jan 2027');
  assert.equal(displayDate(null), '—');
  assert.equal(displayDate('invalid'), '—');
});

test('tenant labels distinguish current, future and ended assignments including cancellation', () => {
  const ended = { start_date: '2026-10-01', end_date: '2026-11-10' };
  const future = { start_date: '2026-12-01', end_date: null };
  assert.equal(tenantStatus([ended], '2026-11-10'), 'Past tenant');
  assert.equal(tenantStatus([ended, future], '2026-11-10'), 'Upcoming tenancy');
  assert.equal(tenantStatus([ended, future], '2026-12-01'), 'Current tenant');
  assert.equal(
    tenantStatus([{ start_date: '2026-12-01', end_date: '2026-11-10' }], '2026-11-10'),
    'Past tenant',
  );
  assert.equal(tenantStatus([], '2026-11-10'), 'Past tenant');
});
