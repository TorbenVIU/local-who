import { isPortInRanges } from './port-ranges.ts';
import type { Framework, PortInfo, PortRange } from './protocol.ts';

export const FRAMEWORK_LABELS: Record<Framework, string> = {
  next: 'Next.js',
  vite: 'Vite',
  storybook: 'Storybook',
  spfx: 'SPFx',
  astro: 'Astro',
  nuxt: 'Nuxt',
  unknown: 'Unbekannt',
};

type AppIdentity = Pick<PortInfo, 'repo' | 'packageName' | 'packageDir'>;

/**
 * Stable key for screenshots: the same app keeps its preview when it moves to another port.
 * Without repo information there is no reliable identity, hence null.
 */
export function appKeyOf(info: AppIdentity): string | null {
  if (!info.repo) return null;
  const root = info.repo.root;
  let suffix = info.packageName ?? '';
  if (!suffix && info.packageDir?.startsWith(root)) {
    suffix = info.packageDir.slice(root.length).replace(/^\//, '');
  }
  return `${root}::${suffix}`;
}

function unscoped(name: string): string {
  return name.replace(/^@[^/]+\//, '').toLowerCase();
}

/** The package name is only interesting when it tells more than the repo name (monorepos). */
export function distinctPackageName(info: Pick<PortInfo, 'repo' | 'packageName'>): string | null {
  if (!info.packageName) return null;
  if (info.repo && unscoped(info.packageName) === info.repo.name.toLowerCase()) return null;
  return info.packageName;
}

/** Orders by repo (repos sorted by their lowest port), then by port, so apps of a repo sit together. */
export function sortPorts(ports: readonly PortInfo[]): PortInfo[] {
  const groupKey = (info: PortInfo): string => info.repo?.root ?? `pid:${info.pid}`;
  const minPort = new Map<string, number>();
  for (const info of ports) {
    const key = groupKey(info);
    minPort.set(key, Math.min(minPort.get(key) ?? Infinity, info.port));
  }
  return [...ports].sort((a, b) => {
    const groupDiff = (minPort.get(groupKey(a)) ?? 0) - (minPort.get(groupKey(b)) ?? 0);
    if (groupDiff !== 0) return groupDiff;
    return a.port - b.port || a.pid - b.pid;
  });
}

export function formatRunningSince(startedAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - startedAt) / 60_000);
  if (minutes < 1) return 'gerade gestartet';
  if (minutes < 60) return `seit ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `seit ${hours} Std.`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'seit 1 Tag' : `seit ${days} Tagen`;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Returns the port of a localhost URL inside the monitored ranges, otherwise null. */
export function monitoredPortOfUrl(
  url: string | undefined,
  ranges: readonly PortRange[],
): number | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!LOCAL_HOSTS.has(parsed.hostname)) return null;
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  return isPortInRanges(port, ranges) ? port : null;
}

export function appUrl(info: Pick<PortInfo, 'port' | 'protocol'>): string {
  return `${info.protocol}://localhost:${info.port}/`;
}
