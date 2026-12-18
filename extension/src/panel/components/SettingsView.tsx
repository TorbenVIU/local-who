import {
  DEFAULT_PORT_RANGES,
  blockedPortsInRanges,
  formatPortRanges,
  parsePortRanges,
  type EditorApp,
  type PingResult,
} from '@localwho/shared';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { requestCapturePermission } from '../../lib/permissions.ts';
import { clearPreviews, previewStats } from '../../lib/previews-db.ts';
import {
  EDITOR_LABELS,
  POLL_INTERVAL_LIMITS,
  RETENTION_LIMITS,
  saveSettings,
  type Settings,
} from '../../lib/settings.ts';
import { BackIcon } from './icons.tsx';

interface SettingsViewProps {
  settings: Settings;
  captureGranted: boolean | null;
  ping: PingResult | null;
  onBack: () => void;
  onPreviewsCleared: () => void;
  notify: (text: string, tone?: 'info' | 'error') => void;
}

const sizeFormat = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 });

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${sizeFormat.format(bytes / 1024)} KB`;
  return `${sizeFormat.format(bytes / 1024 / 1024)} MB`;
}

export function SettingsView(props: SettingsViewProps) {
  const { settings, captureGranted, ping, notify } = props;
  const [rangesText, setRangesText] = useState(() => formatPortRanges(settings.portRanges));
  const parsed = useMemo(() => parsePortRanges(rangesText), [rangesText]);
  const blocked = blockedPortsInRanges(parsed.ranges);
  const unchanged = formatPortRanges(parsed.ranges) === formatPortRanges(settings.portRanges);
  const [stats, setStats] = useState<{ count: number; bytes: number } | null>(null);
  const [statsVersion, setStatsVersion] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    void previewStats().then(setStats);
  }, [statsVersion]);

  const applyRanges = async (): Promise<void> => {
    if (parsed.errors.length > 0) return;
    await saveSettings({ portRanges: parsed.ranges });
    setRangesText(formatPortRanges(parsed.ranges));
    notify('Port-Bereiche gespeichert.');
  };

  const toggleScreenshots = async (enabled: boolean): Promise<void> => {
    if (enabled && !captureGranted && !(await requestCapturePermission())) {
      notify('Ohne Berechtigung gibt es keine Vorschauen.', 'error');
      return;
    }
    await saveSettings({ screenshots: enabled });
  };

  const clearCache = async (): Promise<void> => {
    await clearPreviews();
    setConfirmClear(false);
    setStatsVersion((n) => n + 1);
    props.onPreviewsCleared();
    notify('Alle Vorschauen gelöscht.');
  };

  const manifest = chrome.runtime.getManifest();

  return (
    <div class="settings">
      <div class="settings-header">
        <button type="button" class="icon-button" aria-label="Zurück" onClick={props.onBack}>
          <BackIcon />
        </button>
        <h1>Einstellungen</h1>
      </div>

      <section>
        <label class="field-label" for="port-ranges">
          Überwachte Ports
        </label>
        <textarea
          id="port-ranges"
          rows={3}
          value={rangesText}
          spellcheck={false}
          onInput={(event) => setRangesText(event.currentTarget.value)}
        />
        <p class="hint">Einzelne Ports oder Bereiche, z.B. «3000-3099, 4321».</p>
        {parsed.errors.map((error) => (
          <p key={error} class="field-error">
            {error}
          </p>
        ))}
        {blocked.length > 0 && (
          <p class="notice notice-warning">
            Chrome blockiert {blocked.length === 1 ? 'Port' : 'die Ports'} {blocked.join(', ')}.
            Dort laufende Apps lassen sich nicht im Browser öffnen.
          </p>
        )}
        <div class="row">
          <button
            type="button"
            class="button button-primary"
            disabled={parsed.errors.length > 0 || unchanged}
            onClick={() => void applyRanges()}
          >
            Übernehmen
          </button>
          <button
            type="button"
            class="button"
            onClick={() => setRangesText(formatPortRanges(DEFAULT_PORT_RANGES))}
          >
            Standard
          </button>
        </div>
      </section>

      <section class="grid">
        <label class="field-label" for="poll-interval">
          Abfrage-Intervall (Sekunden)
        </label>
        <input
          id="poll-interval"
          type="number"
          min={POLL_INTERVAL_LIMITS.min}
          max={POLL_INTERVAL_LIMITS.max}
          value={settings.pollIntervalSec}
          onChange={(event) =>
            void saveSettings({ pollIntervalSec: Number(event.currentTarget.value) })
          }
        />

        <label class="field-label" for="editor">
          «Ordner öffnen» mit
        </label>
        <select
          id="editor"
          value={settings.editor}
          onChange={(event) =>
            void saveSettings({ editor: event.currentTarget.value as EditorApp })
          }
        >
          {Object.entries(EDITOR_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </section>

      <section>
        <h2>Vorschaubilder</h2>
        <label class="toggle">
          <input
            type="checkbox"
            checked={settings.screenshots && captureGranted === true}
            onChange={(event) => void toggleScreenshots(event.currentTarget.checked)}
          />
          Screenshots von geöffneten App-Tabs speichern
        </label>
        <p class="hint">
          localWho fotografiert nur den sichtbaren Tab einer laufenden App, höchstens alle 5
          Minuten, und speichert pro App ein Bild lokal. Chrome verlangt dafür Zugriff auf alle
          Websites.
        </p>
        <div class="grid">
          <label class="field-label" for="retention">
            Aufbewahrung (Tage)
          </label>
          <input
            id="retention"
            type="number"
            min={RETENTION_LIMITS.min}
            max={RETENTION_LIMITS.max}
            value={settings.retentionDays}
            onChange={(event) => {
              void saveSettings({ retentionDays: Number(event.currentTarget.value) }).then(() =>
                chrome.runtime.sendMessage({ type: 'cleanup-previews' }),
              );
            }}
          />
        </div>
        <p class="hint">
          {stats ? `${stats.count} Vorschauen · ${formatBytes(stats.bytes)}` : '…'} · maximal 50
        </p>
        {confirmClear ? (
          <div class="row">
            <button type="button" class="button button-danger" onClick={() => void clearCache()}>
              Wirklich löschen
            </button>
            <button type="button" class="button" onClick={() => setConfirmClear(false)}>
              Abbrechen
            </button>
          </div>
        ) : (
          <button
            type="button"
            class="button"
            disabled={!stats?.count}
            onClick={() => setConfirmClear(true)}
          >
            Alle Vorschauen löschen
          </button>
        )}
      </section>

      <section class="about">
        <h2>Info</h2>
        <dl>
          <dt>Extension</dt>
          <dd>
            v{manifest.version} · <code>{chrome.runtime.id}</code>
          </dd>
          <dt>Helper</dt>
          <dd>{ping ? `v${ping.version} · Node ${ping.node}` : 'nicht verbunden'}</dd>
        </dl>
      </section>
    </div>
  );
}
