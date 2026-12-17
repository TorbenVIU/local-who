import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { selectExpiredPreviews } from '../src/retention.ts';

const DAY = 24 * 60 * 60_000;
const now = 100 * DAY;

describe('selectExpiredPreviews', () => {
  it('drops entries not seen within the retention period', () => {
    const records = [
      { appKey: 'fresh', lastSeen: now - DAY },
      { appKey: 'old', lastSeen: now - 31 * DAY },
      { appKey: 'edge', lastSeen: now - 30 * DAY },
    ];
    assert.deepEqual(selectExpiredPreviews(records, 30, 50, now), ['old']);
  });

  it('keeps at most the cap, removing the least recently seen', () => {
    const records = Array.from({ length: 55 }, (_, i) => ({
      appKey: `app${i}`,
      lastSeen: now - i,
    }));
    const removed = selectExpiredPreviews(records, 30, 50, now);
    assert.deepEqual(removed, ['app50', 'app51', 'app52', 'app53', 'app54']);
  });

  it('combines both rules', () => {
    const records = [
      ...Array.from({ length: 51 }, (_, i) => ({ appKey: `app${i}`, lastSeen: now - i })),
      { appKey: 'ancient', lastSeen: 0 },
    ];
    assert.deepEqual(selectExpiredPreviews(records, 30, 50, now), ['ancient', 'app50']);
  });
});
