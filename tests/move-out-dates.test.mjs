import test from 'node:test';
import assert from 'node:assert/strict';
import { moveOutDates } from '../src/move-out-dates.ts';

test('move-out form uses valid defaults and bounds for scheduled, ended and future assignments', () => {
  const item = { start_date: '2026-10-01', end_date: '2026-11-04' };
  assert.deepEqual(moveOutDates(item, '2026-11-03'), {
    min: '2026-10-02',
    max: '2026-11-04',
    suggested: '2026-11-03',
  });
  assert.equal(moveOutDates(item, '2026-11-12').suggested, '2026-11-04');
  assert.equal(moveOutDates({ start_date: '2026-11-30' }, '2026-11-03').suggested, '2026-12-01');
  assert.equal(moveOutDates({ start_date: '2028-02-28' }, '2028-02-28').min, '2028-02-29');
});
