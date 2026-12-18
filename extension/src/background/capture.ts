import { monitoredPortOfUrl } from '@localwho/shared';
import { broadcast, type CaptureApp, type CaptureOutcome } from '../lib/messages.ts';
import { sendOneShot } from '../lib/native-client.ts';
import { hasCapturePermission } from '../lib/permissions.ts';
import { cleanupPreviews, getPreviewMeta, putPreview } from '../lib/previews-db.ts';
import { captureAppOf, readScanCache } from '../lib/scan-cache.ts';
import { loadSettings } from '../lib/settings.ts';

const MIN_CAPTURE_INTERVAL_MS = 5 * 60_000;
/** Chrome allows about two captureVisibleTab calls per second. */
const CAPTURE_GAP_MS = 600;
const SCAN_CACHE_MAX_AGE_MS = 15_000;
const RESOLVE_CACHE_MS = 30_000;
const PREVIEW_WIDTH = 480;
const PREVIEW_MAX_ASPECT = 1.25;

let lastCaptureAt = 0;
let queue: Promise<unknown> = Promise.resolve();
const resolved = new Map<number, { at: number; app: CaptureApp | null }>();

/**
 * Which app runs on the port? From the open panel's last scan if fresh, otherwise from a
 * one-shot helper call. A port with two listeners (IPv4 + IPv6) is ambiguous: no screenshot.
 */
async function resolveApp(port: number): Promise<CaptureApp | null> {
  const cached = await readScanCache(SCAN_CACHE_MAX_AGE_MS);
  if (cached) {
    const entries = cached.filter((p) => p.port === port);
    return entries.length === 1 && !entries[0]?.sharedPort ? (entries[0]?.app ?? null) : null;
  }

  const memo = resolved.get(port);
  if (memo && Date.now() - memo.at < RESOLVE_CACHE_MS) return memo.app;

  const app = await sendOneShot('scan', { portRanges: [[port, port]], probeProtocol: false }).then(
    (scan) => {
      const entries = scan.ports.filter((p) => p.port === port);
      return entries.length === 1 && entries[0] ? captureAppOf(entries[0]) : null;
    },
    () => null,
  );
  resolved.set(port, { at: Date.now(), app });
  return app;
}

async function downscale(dataUrl: string): Promise<{ image: Blob }> {
  const source = await (await fetch(dataUrl)).blob();
  const probe = await createImageBitmap(source);
  const scale = Math.min(1, PREVIEW_WIDTH / probe.width);
  const width = Math.round(probe.width * scale);
  const scaledHeight = Math.round(probe.height * scale);
  probe.close();

  const bitmap = await createImageBitmap(source, {
    resizeWidth: width,
    resizeHeight: scaledHeight,
    resizeQuality: 'high',
  });
  const height = Math.min(scaledHeight, Math.round(width * PREVIEW_MAX_ASPECT));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D-Kontext nicht verfügbar');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { image: await canvas.convertToBlob({ type: 'image/webp', quality: 0.7 }) };
}

/** Favicon from Chrome's own favicon cache (`_favicon` API): no request to the dev server. */
async function cachedFavicon(pageUrl: string): Promise<Blob | null> {
  try {
    const url = new URL(chrome.runtime.getURL('/_favicon/'));
    url.searchParams.set('pageUrl', pageUrl);
    url.searchParams.set('size', '32');
    const response = await fetch(url);
    const blob = response.ok ? await response.blob() : null;
    return blob?.size ? blob : null;
  } catch {
    return null;
  }
}

async function waitForCaptureSlot(): Promise<void> {
  const wait = lastCaptureAt + CAPTURE_GAP_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCaptureAt = Date.now();
}

async function isStillVisible(tabId: number, url: string): Promise<boolean> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return !!tab?.active && tab.url === url;
}

interface CaptureOptions {
  /** Manual refresh from the panel: ignores the 5-minute limit. */
  force: boolean;
  /** App identity the panel already knows. */
  app?: CaptureApp;
}

async function captureTabNow(tabId: number, options: CaptureOptions): Promise<CaptureOutcome> {
  const settings = await loadSettings();
  if (!settings.screenshots) return { ok: false, reason: 'disabled' };
  if (!(await hasCapturePermission())) return { ok: false, reason: 'no-permission' };

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const url = tab?.url;
  const port = monitoredPortOfUrl(url, settings.portRanges);
  if (!tab || !url || port === null || !tab.active || tab.status !== 'complete') {
    return { ok: false, reason: 'tab-not-visible' };
  }
  const win = await chrome.windows.get(tab.windowId).catch(() => null);
  if (!win?.focused || win.state === 'minimized') {
    return { ok: false, reason: 'tab-not-visible' };
  }

  const app = options.app ?? (await resolveApp(port));
  if (!app) return { ok: false, reason: 'unknown-app' };

  const existing = await getPreviewMeta(app.appKey);
  if (!options.force && existing && Date.now() - existing.capturedAt < MIN_CAPTURE_INTERVAL_MS) {
    return { ok: false, reason: 'rate-limited' };
  }

  await waitForCaptureSlot();
  if (!(await isStillVisible(tabId, url))) return { ok: false, reason: 'tab-not-visible' };
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
    format: 'jpeg',
    quality: 85,
  });
  // The user may have switched tabs while capturing; never store a picture of another page.
  if (!(await isStillVisible(tabId, url))) return { ok: false, reason: 'tab-not-visible' };

  const [{ image }, favicon] = await Promise.all([downscale(dataUrl), cachedFavicon(url)]);
  const now = Date.now();
  await putPreview({
    appKey: app.appKey,
    repoName: app.repoName,
    packageName: app.packageName,
    image,
    favicon,
    title: tab.title ?? '',
    urlPath: new URL(url).pathname,
    port,
    capturedAt: now,
    lastSeen: now,
    size: image.size + (favicon?.size ?? 0),
  });
  await cleanupPreviews(settings.retentionDays);
  await broadcast({ type: 'preview-updated', appKey: app.appKey });
  return { ok: true };
}

/** Captures run one after another, so the rate limit and visibility checks hold. */
export function captureTab(tabId: number, options: CaptureOptions): Promise<CaptureOutcome> {
  const run = queue.then(() =>
    captureTabNow(tabId, options).catch((): CaptureOutcome => ({ ok: false, reason: 'failed' })),
  );
  queue = run;
  return run;
}
