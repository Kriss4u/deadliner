import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDuration, parseLocalDateTime } from '../src/lib/time.js';

describe('time helpers', () => {
  it('formats durations', () => {
    assert.equal(formatDuration(3 * 86_400_000 + 4 * 3_600_000), '3d 4h');
    assert.equal(formatDuration(5 * 3_600_000 + 12 * 60_000), '5h 12m');
    assert.equal(formatDuration(30_000), '1m');
  });

  it('converts local form time to UTC using the browser offset', () => {
    // Berlin in winter is UTC+1, getTimezoneOffset() returns -60.
    assert.equal(parseLocalDateTime('2026-12-24T18:00', -60).toISOString(), '2026-12-24T17:00:00.000Z');
    assert.equal(parseLocalDateTime('2026-12-24T18:00', 0).toISOString(), '2026-12-24T18:00:00.000Z');
    assert.ok(Number.isNaN(parseLocalDateTime('tomorrow', 0).getTime()));
  });
});
