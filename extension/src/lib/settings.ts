import {
  DEFAULT_PORT_RANGES,
  isValidPortRanges,
  type EditorApp,
  type PortRange,
} from '@localwho/shared';

export type Layout = 'grid' | 'list';

export interface Settings {
  portRanges: PortRange[];
  pollIntervalSec: number;
  /** User wish; previews additionally need the optional `<all_urls>` permission. */
  screenshots: boolean;
  retentionDays: number;
  editor: EditorApp;
  layout: Layout;
}

export const DEFAULT_SETTINGS: Settings = {
  portRanges: DEFAULT_PORT_RANGES,
  pollIntervalSec: 3,
  screenshots: true,
  retentionDays: 30,
  editor: 'vscode',
  layout: 'grid',
};

export const POLL_INTERVAL_LIMITS = { min: 1, max: 60 } as const;
export const RETENTION_LIMITS = { min: 1, max: 365 } as const;

export const EDITOR_LABELS: Record<EditorApp, string> = {
  vscode: 'Visual Studio Code',
  cursor: 'Cursor',
  webstorm: 'WebStorm',
  zed: 'Zed',
  finder: 'Finder',
};

const STORAGE_KEY = 'settings';

function clampInt(value: unknown, limits: { min: number; max: number }, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.round(number)));
}

export function sanitizeSettings(raw: unknown): Settings {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Settings>;
  return {
    portRanges: isValidPortRanges(value.portRanges)
      ? value.portRanges
      : DEFAULT_SETTINGS.portRanges,
    pollIntervalSec: clampInt(
      value.pollIntervalSec,
      POLL_INTERVAL_LIMITS,
      DEFAULT_SETTINGS.pollIntervalSec,
    ),
    screenshots:
      typeof value.screenshots === 'boolean' ? value.screenshots : DEFAULT_SETTINGS.screenshots,
    retentionDays: clampInt(value.retentionDays, RETENTION_LIMITS, DEFAULT_SETTINGS.retentionDays),
    editor:
      typeof value.editor === 'string' && value.editor in EDITOR_LABELS
        ? value.editor
        : DEFAULT_SETTINGS.editor,
    layout: value.layout === 'list' ? 'list' : DEFAULT_SETTINGS.layout,
  };
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return sanitizeSettings(stored[STORAGE_KEY]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitizeSettings({ ...(await loadSettings()), ...patch });
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export function onSettingsChanged(callback: (settings: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    const change = changes[STORAGE_KEY];
    if (area === 'local' && change) callback(sanitizeSettings(change.newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
