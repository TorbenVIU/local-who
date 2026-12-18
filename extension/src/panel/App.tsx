import {
  appKeyOf,
  appUrl,
  formatPortRanges,
  sortPorts,
  type KillResult,
  type PortInfo,
} from '@localwho/shared';
import { useCallback, useMemo, useState } from 'preact/hooks';
import type { CaptureFailure, CaptureOutcome, RuntimeMessage } from '../lib/messages.ts';
import { requestCapturePermission } from '../lib/permissions.ts';
import { captureAppOf } from '../lib/scan-cache.ts';
import { EDITOR_LABELS, saveSettings } from '../lib/settings.ts';
import { openApp } from '../lib/tabs.ts';
import { HelperProblem } from './components/HelperProblem.tsx';
import { GridIcon, ListIcon, Logo, RefreshIcon, SettingsIcon } from './components/icons.tsx';
import { ServerTile } from './components/ServerTile.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { StopDialog } from './components/StopDialog.tsx';
import {
  useCapturePermission,
  useSettings,
  useToasts,
  useWindowId,
} from './hooks/useExtensionState.ts';
import { useHelper } from './hooks/useHelper.ts';
import { usePreviews } from './hooks/usePreviews.ts';

const CAPTURE_MESSAGES: Record<CaptureFailure, string> = {
  disabled: 'Vorschauen sind ausgeschaltet.',
  'no-permission': 'Für Vorschauen fehlt noch die Berechtigung.',
  'tab-not-visible': 'Öffne die App zuerst im aktiven Tab dieses Fensters.',
  'unknown-app': 'Die App im Tab lässt sich keinem Repo zuordnen.',
  'rate-limited': 'Vorschau ist noch aktuell.',
  failed: 'Die Vorschau konnte nicht erstellt werden.',
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function App() {
  const settings = useSettings();
  const captureGranted = useCapturePermission();
  const windowId = useWindowId();
  const helper = useHelper(settings);
  const { toasts, show } = useToasts();
  const [view, setView] = useState<'list' | 'settings'>('list');
  const [stopTarget, setStopTarget] = useState<PortInfo | null>(null);

  const ports = useMemo(() => sortPorts(helper.scan?.ports ?? []), [helper.scan]);
  const appKeys = useMemo(
    () => ports.map(appKeyOf).filter((key): key is string => key !== null),
    [ports],
  );
  const { previews, reload: reloadPreviews } = usePreviews(appKeys);
  const previewsActive = !!settings?.screenshots && captureGranted === true;
  const now = Date.now();

  const onOpen = useCallback(
    (info: PortInfo) => {
      if (windowId === null) return;
      openApp(info, windowId).catch((error: unknown) => show(errorText(error), 'error'));
    },
    [windowId, show],
  );

  const onCopy = useCallback(
    (info: PortInfo) => {
      navigator.clipboard.writeText(appUrl(info)).then(
        () => show(`${appUrl(info)} kopiert.`),
        () => show('Kopieren nicht möglich.', 'error'),
      );
    },
    [show],
  );

  const onOpenFolder = useCallback(
    (info: PortInfo) => {
      const path = info.repo?.root ?? info.cwd;
      if (!path || !settings) return;
      helper.request('openFolder', { path, app: settings.editor }).then(
        ({ openedWith }) => {
          if (openedWith !== settings.editor) {
            show(`${EDITOR_LABELS[settings.editor]} nicht gefunden, im Finder geöffnet.`);
          }
        },
        (error: unknown) => show(errorText(error), 'error'),
      );
    },
    [helper, settings, show],
  );

  const onRefreshPreview = useCallback(
    (info: PortInfo) => {
      const app = captureAppOf(info);
      if (windowId === null || !app) return;
      const message: RuntimeMessage = { type: 'capture-now', windowId, port: info.port, app };
      chrome.runtime.sendMessage<RuntimeMessage, CaptureOutcome>(message).then(
        (outcome) => {
          if (outcome.ok) show('Vorschau aktualisiert.');
          else show(CAPTURE_MESSAGES[outcome.reason], 'error');
        },
        () => show(CAPTURE_MESSAGES.failed, 'error'),
      );
    },
    [windowId, show],
  );

  const onStopped = useCallback(
    (result: KillResult) => {
      const port = stopTarget?.port;
      setStopTarget(null);
      const count = result.killedPids.length;
      show(`Port ${port} ist frei, ${count} ${count === 1 ? 'Prozess' : 'Prozesse'} beendet.`);
      helper.refresh();
    },
    [stopTarget, show, helper],
  );

  if (!settings) return null;

  const { status } = helper;
  const extensionVersion = chrome.runtime.getManifest().version;
  const hasList = helper.scan !== null;
  const folderLabel =
    settings.editor === 'finder'
      ? 'Im Finder öffnen'
      : `In ${EDITOR_LABELS[settings.editor]} öffnen`;
  const nextLayout = settings.layout === 'grid' ? 'list' : 'grid';

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <Logo />
          <span>localWho</span>
          {hasList && <span class="count">{ports.length}</span>}
        </div>
        <div class="topbar-actions">
          {view === 'list' && (
            <button
              type="button"
              class="icon-button"
              title={nextLayout === 'list' ? 'Als Liste anzeigen' : 'Als Kacheln anzeigen'}
              aria-label={nextLayout === 'list' ? 'Als Liste anzeigen' : 'Als Kacheln anzeigen'}
              onClick={() => void saveSettings({ layout: nextLayout })}
            >
              {nextLayout === 'list' ? <ListIcon /> : <GridIcon />}
            </button>
          )}
          <button
            type="button"
            class={`icon-button${helper.scanning ? ' spinning' : ''}`}
            title="Jetzt aktualisieren"
            aria-label="Jetzt aktualisieren"
            disabled={status.kind !== 'ready'}
            onClick={helper.refresh}
          >
            <RefreshIcon />
          </button>
          <button
            type="button"
            class={`icon-button${view === 'settings' ? ' active' : ''}`}
            title="Einstellungen"
            aria-label="Einstellungen"
            onClick={() => setView(view === 'settings' ? 'list' : 'settings')}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      {view === 'settings' ? (
        <SettingsView
          settings={settings}
          captureGranted={captureGranted}
          ping={status.kind === 'ready' ? status.ping : null}
          onBack={() => setView('list')}
          onPreviewsCleared={reloadPreviews}
          notify={show}
        />
      ) : (
        <main class="content">
          {status.kind === 'failed' && (
            <HelperProblem
              failure={status.failure}
              message={status.message}
              compact={hasList}
              onRetry={helper.retry}
            />
          )}

          {status.kind === 'ready' && status.ping.version !== extensionVersion && (
            <p class="notice notice-warning">
              Helper v{status.ping.version} und Extension v{extensionVersion} sind unterschiedlich
              gebaut. Im Repo <code>npm run install-host</code> ausführen.
            </p>
          )}

          {settings.screenshots && captureGranted === false && (
            <section class="notice notice-info">
              <strong>Vorschaubilder aktivieren?</strong>
              <p class="small">
                localWho fotografiert Tabs deiner laufenden Apps, damit du sie hier wiedererkennst.
                Chrome verlangt dafür Zugriff auf alle Websites; genutzt wird er nur für
                localhost-Tabs. Die Bilder bleiben lokal.
              </p>
              <div class="row">
                <button
                  type="button"
                  class="button button-primary"
                  onClick={() => void requestCapturePermission()}
                >
                  Erlauben
                </button>
                <button
                  type="button"
                  class="button"
                  onClick={() => void saveSettings({ screenshots: false })}
                >
                  Ohne Vorschau
                </button>
              </div>
            </section>
          )}

          {helper.scanError && status.kind === 'ready' && (
            <p class="notice notice-error">Scan fehlgeschlagen: {helper.scanError}</p>
          )}

          {status.kind === 'connecting' && !hasList && (
            <p class="empty muted">Verbinde mit dem Helper …</p>
          )}

          {hasList && ports.length === 0 && (
            <div class="empty">
              <p>Keine Dev-Server aktiv</p>
              <p class="small muted">Überwacht: {formatPortRanges(settings.portRanges)}</p>
            </div>
          )}

          {ports.length > 0 && (
            <div
              class={`servers servers-${settings.layout}${status.kind === 'failed' ? ' stale' : ''}`}
            >
              {ports.map((info) => {
                const key = appKeyOf(info);
                return (
                  <ServerTile
                    key={`${info.port}/${info.pid}`}
                    info={info}
                    preview={key ? previews.get(key) : undefined}
                    previewsActive={previewsActive}
                    folderLabel={folderLabel}
                    now={now}
                    onOpen={onOpen}
                    onCopy={onCopy}
                    onOpenFolder={onOpenFolder}
                    onStop={setStopTarget}
                    onRefreshPreview={onRefreshPreview}
                  />
                );
              })}
            </div>
          )}
        </main>
      )}

      {stopTarget && (
        <StopDialog
          info={stopTarget}
          request={helper.request}
          onClose={() => setStopTarget(null)}
          onStopped={onStopped}
        />
      )}

      <div class="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} class={`toast toast-${toast.tone}`}>
            {toast.text}
          </div>
        ))}
      </div>
    </div>
  );
}
