import { EXTENSION_PUBLIC_KEY } from '@localwho/shared';

export function createManifest(version: string): chrome.runtime.ManifestV3 {
  const icons = {
    16: 'icons/16.png',
    32: 'icons/32.png',
    48: 'icons/48.png',
    128: 'icons/128.png',
  };
  return {
    manifest_version: 3,
    name: 'localWho',
    version,
    description: 'Zeigt, welche lokalen Dev-Server laufen und zu welchem Repo sie gehören.',
    key: EXTENSION_PUBLIC_KEY,
    minimum_chrome_version: '123',
    icons,
    action: { default_title: 'localWho öffnen', default_icon: icons },
    side_panel: { default_path: 'panel.html' },
    background: { service_worker: 'service-worker.js', type: 'module' },
    permissions: ['sidePanel', 'nativeMessaging', 'storage', 'alarms', 'favicon'],
    host_permissions: [
      'http://localhost/*',
      'https://localhost/*',
      'http://127.0.0.1/*',
      'https://127.0.0.1/*',
    ],
    // captureVisibleTab requires <all_urls> (or activeTab); host permissions for localhost are
    // not enough. Requested only when the user turns on previews.
    optional_host_permissions: ['<all_urls>'],
  };
}
