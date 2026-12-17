import { monitoredPortOfUrl } from '@localwho/shared';
import { isRuntimeMessage, type CaptureOutcome } from '../lib/messages.ts';
import { cleanupPreviews } from '../lib/previews-db.ts';
import { loadSettings } from '../lib/settings.ts';
import { captureTab } from './capture.ts';

const CLEANUP_ALARM = 'cleanup-previews';
const CAPTURE_DELAY_MS = 2000;
const STARTUP_CLEANUP_THROTTLE_MS = 60 * 60_000;

async function cleanup(): Promise<void> {
  const { retentionDays } = await loadSettings();
  await cleanupPreviews(retentionDays);
  await chrome.storage.local.set({ lastCleanupAt: Date.now() });
}

/** The worker wakes up for every tab switch; clean up on start, but at most once an hour. */
async function cleanupOnStart(): Promise<void> {
  const { lastCleanupAt } = await chrome.storage.local.get('lastCleanupAt');
  if (
    typeof lastCleanupAt === 'number' &&
    Date.now() - lastCleanupAt < STARTUP_CLEANUP_THROTTLE_MS
  ) {
    return;
  }
  await cleanup();
}

async function setup(): Promise<void> {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  if (!(await chrome.alarms.get(CLEANUP_ALARM))) {
    await chrome.alarms.create(CLEANUP_ALARM, { periodInMinutes: 24 * 60 });
  }
}

chrome.runtime.onInstalled.addListener(() => void setup());
chrome.runtime.onStartup.addListener(() => void setup());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CLEANUP_ALARM) void cleanup();
});
void cleanupOnStart();

// Debounced per tab: the page gets two seconds to render before it is photographed.
const timers = new Map<number, ReturnType<typeof setTimeout>>();

async function scheduleCapture(tabId: number, url: string | undefined): Promise<void> {
  const { portRanges } = await loadSettings();
  if (monitoredPortOfUrl(url, portRanges) === null) return;
  clearTimeout(timers.get(tabId));
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      void captureTab(tabId, { force: false });
    }, CAPTURE_DELAY_MS),
  );
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'complete' && tab.active) void scheduleCapture(tabId, tab.url);
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then(
    (tab) => scheduleCapture(tabId, tab.url),
    () => undefined,
  );
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  void chrome.tabs.query({ active: true, windowId }).then(([tab]) => {
    if (tab?.id !== undefined) return scheduleCapture(tab.id, tab.url);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isRuntimeMessage(message)) return;

  if (message.type === 'capture-now') {
    void (async (): Promise<CaptureOutcome> => {
      const [tab] = await chrome.tabs.query({ active: true, windowId: message.windowId });
      const { portRanges } = await loadSettings();
      if (tab?.id === undefined || monitoredPortOfUrl(tab.url, portRanges) !== message.port) {
        return { ok: false, reason: 'tab-not-visible' };
      }
      return captureTab(tab.id, { force: true, app: message.app });
    })().then(sendResponse);
    return true;
  }

  if (message.type === 'cleanup-previews') {
    void cleanup().then(() => sendResponse({ ok: true }));
    return true;
  }
  return undefined;
});
