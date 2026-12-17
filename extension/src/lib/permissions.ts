const CAPTURE_PERMISSION: chrome.permissions.Permissions = { origins: ['<all_urls>'] };

export function hasCapturePermission(): Promise<boolean> {
  return chrome.permissions.contains(CAPTURE_PERMISSION);
}

/** Must be called from a user gesture (click in the side panel). */
export function requestCapturePermission(): Promise<boolean> {
  return chrome.permissions.request(CAPTURE_PERMISSION);
}

export function onCapturePermissionChanged(callback: () => void): () => void {
  chrome.permissions.onAdded.addListener(callback);
  chrome.permissions.onRemoved.addListener(callback);
  return () => {
    chrome.permissions.onAdded.removeListener(callback);
    chrome.permissions.onRemoved.removeListener(callback);
  };
}
