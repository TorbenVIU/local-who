import type { PortRange } from './protocol.ts';

export const DEFAULT_PORT_RANGES: PortRange[] = [
  [3000, 3099],
  [4173, 4180],
  [4321, 4321],
  [5173, 5199],
  [6006, 6010],
];

/** Ports Chrome refuses to load (net/base/port_util.cc, kRestrictedPorts). */
export const CHROME_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

export interface ParsedPortRanges {
  ranges: PortRange[];
  errors: string[];
}

const MIN_PORT = 1;
const MAX_PORT = 65535;

function parsePort(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return port >= MIN_PORT && port <= MAX_PORT ? port : null;
}

/** Parses input like `3000-3099, 4321` into sorted, merged ranges. */
export function parsePortRanges(input: string): ParsedPortRanges {
  const ranges: PortRange[] = [];
  const errors: string[] = [];
  const tokens = input
    .split(/[,;\s]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const parts = token.split(/[-–]/);
    if (parts.length > 2) {
      errors.push(`«${token}» ist kein gültiger Bereich.`);
      continue;
    }
    const start = parsePort(parts[0] ?? '');
    const end = parts.length === 2 ? parsePort(parts[1] ?? '') : start;
    if (start === null || end === null) {
      errors.push(`«${token}» enthält keinen gültigen Port (${MIN_PORT}–${MAX_PORT}).`);
      continue;
    }
    if (start > end) {
      errors.push(`«${token}»: Der Anfang liegt nach dem Ende.`);
      continue;
    }
    ranges.push([start, end]);
  }

  if (tokens.length === 0) errors.push('Mindestens ein Port oder Bereich ist nötig.');
  return { ranges: normalizePortRanges(ranges), errors };
}

export function normalizePortRanges(ranges: readonly PortRange[]): PortRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export function formatPortRanges(ranges: readonly PortRange[]): string {
  return ranges.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(', ');
}

export function isPortInRanges(port: number, ranges: readonly PortRange[]): boolean {
  return ranges.some(([start, end]) => port >= start && port <= end);
}

export function blockedPortsInRanges(ranges: readonly PortRange[]): number[] {
  return [...CHROME_BLOCKED_PORTS].filter((port) => isPortInRanges(port, ranges));
}

export function isValidPortRanges(value: unknown): value is PortRange[] {
  return (
    Array.isArray(value) &&
    value.every(
      (range) =>
        Array.isArray(range) &&
        range.length === 2 &&
        range.every((n) => Number.isInteger(n) && n >= MIN_PORT && n <= MAX_PORT) &&
        (range[0] as number) <= (range[1] as number),
    )
  );
}
