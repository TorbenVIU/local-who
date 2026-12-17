import { appUrl, type PortInfo } from '@localwho/shared';

const LOCALHOST_PATTERNS = [
  'http://localhost/*',
  'https://localhost/*',
  'http://127.0.0.1/*',
  'https://127.0.0.1/*',
];

function portOf(url: string | undefined): number | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
  } catch {
    return null;
  }
}

/** Tabs the user already opened for this port; readable thanks to the localhost host permissions. */
export async function tabsForPort(port: number): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({ url: LOCALHOST_PATTERNS });
  return tabs.filter((tab) => portOf(tab.url) === port);
}

/** Focuses an existing tab of the app (preferably in this window), otherwise opens a new one. */
export async function openApp(
  info: Pick<PortInfo, 'port' | 'protocol'>,
  windowId: number,
): Promise<void> {
  const tabs = await tabsForPort(info.port);
  const tab = tabs.find((t) => t.windowId === windowId) ?? tabs[0];
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== windowId) await chrome.windows.update(tab.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: appUrl(info), windowId });
}
