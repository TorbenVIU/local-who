/** Messages between side panel and service worker. */

export interface CaptureApp {
  appKey: string;
  repoName: string;
  packageName: string | null;
}

export type RuntimeMessage =
  | { type: 'capture-now'; windowId: number; port: number; app: CaptureApp }
  | { type: 'preview-updated'; appKey: string }
  | { type: 'cleanup-previews' };

export type CaptureFailure =
  'disabled' | 'no-permission' | 'tab-not-visible' | 'unknown-app' | 'rate-limited' | 'failed';

export type CaptureOutcome = { ok: true } | { ok: false; reason: CaptureFailure };

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  return typeof value === 'object' && value !== null && 'type' in value;
}

export async function broadcast(message: RuntimeMessage): Promise<void> {
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // No side panel open: nobody to notify.
  }
}
