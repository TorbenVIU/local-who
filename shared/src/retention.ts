const DAY_MS = 24 * 60 * 60_000;

/**
 * Picks preview cache entries to delete: everything not seen within the retention period,
 * then the least recently seen entries beyond the hard cap.
 */
export function selectExpiredPreviews(
  records: readonly { appKey: string; lastSeen: number }[],
  retentionDays: number,
  maxEntries: number,
  now: number,
): string[] {
  const cutoff = now - retentionDays * DAY_MS;
  const expired = records.filter((r) => r.lastSeen < cutoff).map((r) => r.appKey);
  const remaining = records
    .filter((r) => r.lastSeen >= cutoff)
    .sort((a, b) => b.lastSeen - a.lastSeen);
  return [...expired, ...remaining.slice(maxEntries).map((r) => r.appKey)];
}
