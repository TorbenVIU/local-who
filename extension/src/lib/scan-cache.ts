import { appKeyOf, distinctPackageName, type PortInfo } from '@localwho/shared';
import type { CaptureApp } from './messages.ts';

/**
 * The open side panel shares its latest scan with the service worker via session storage, so
 * a screenshot can be assigned to its app without asking the helper again.
 */
export interface CachedPort {
  port: number;
  sharedPort: boolean;
  app: CaptureApp | null;
}

interface CachedScan {
  at: number;
  ports: CachedPort[];
}

const KEY = 'lastScan';

/** SPFx is excluded: localhost:4321 only serves bundles, the workbench lives on SharePoint. */
export function captureAppOf(info: PortInfo): CaptureApp | null {
  if (info.framework === 'spfx') return null;
  const appKey = appKeyOf(info);
  if (!appKey || !info.repo) return null;
  return { appKey, repoName: info.repo.name, packageName: distinctPackageName(info) };
}

export async function writeScanCache(ports: readonly PortInfo[]): Promise<void> {
  const value: CachedScan = {
    at: Date.now(),
    ports: ports.map((info) => ({
      port: info.port,
      sharedPort: info.sharedPort,
      app: captureAppOf(info),
    })),
  };
  await chrome.storage.session.set({ [KEY]: value });
}

export async function readScanCache(maxAgeMs: number): Promise<CachedPort[] | null> {
  const stored = (await chrome.storage.session.get(KEY))[KEY] as CachedScan | undefined;
  if (!stored || Date.now() - stored.at > maxAgeMs) return null;
  return stored.ports;
}
