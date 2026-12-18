import {
  EXTENSION_ID,
  HOST_NAME,
  PROTOCOL_VERSION,
  isPortInRanges,
  type ErrorCode,
  type HelperRequest,
  type HelperResponse,
  type KillPlan,
  type PlannedProcess,
} from '@localwho/shared';
import type { CaptureOutcome, RuntimeMessage } from '../lib/messages.ts';
import { cleanupPreviews } from '../lib/previews-db.ts';
import { loadSettings } from '../lib/settings.ts';
import type { MockOptions } from './options.ts';
import { toPortInfo, type MockServer } from './scenarios.ts';
import { storePreview } from './screenshots.ts';

export const MOCK_VERSION = '0.0.0-mock';

/** Sends a line to the mock shell's action log (and the console). */
export function log(text: string): void {
  console.info(`[localWho mock] ${text}`);
  if (window.parent !== window) {
    window.parent.postMessage({ source: 'localwho-mock', text }, window.location.origin);
  }
}

class MockEvent<A extends unknown[]> {
  private readonly listeners = new Set<(...args: A) => unknown>();
  addListener = (listener: (...args: A) => unknown): void => void this.listeners.add(listener);
  removeListener = (listener: (...args: A) => unknown): void =>
    void this.listeners.delete(listener);
  hasListener = (listener: (...args: A) => unknown): boolean => this.listeners.has(listener);
  emit(...args: A): void {
    for (const listener of [...this.listeners]) listener(...args);
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

class HelperError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Plays the native helper: same requests, same responses, but backed by mock servers. */
export class MockHelper {
  private readonly startedAt = new Map<MockServer, number>();
  private readonly plans = new Map<string, { plan: KillPlan; servers: MockServer[] }>();
  private connections = 0;
  private servers: MockServer[];
  private readonly options: MockOptions;

  constructor(servers: MockServer[], options: MockOptions) {
    this.servers = servers;
    this.options = options;
    const now = Date.now();
    for (const server of servers) this.startedAt.set(server, now - server.ageMinutes * 60_000);
  }

  startedAtOf = (server: MockServer): number => this.startedAt.get(server) ?? Date.now();

  allServers(): readonly MockServer[] {
    return this.servers;
  }

  serverOnPort(port: number): MockServer | undefined {
    return this.servers.find((server) => server.port === port && !server.sharedPort);
  }

  /** Failure the connection runs into right away (or later, for `crash`). */
  connectionFailure(): { message: string; afterMs: number } | null {
    this.connections += 1;
    switch (this.options.scenario) {
      case 'not-installed':
        return { message: 'Specified native messaging host not found.', afterMs: 80 };
      case 'forbidden':
        return {
          message: 'Access to the specified native messaging host is forbidden.',
          afterMs: 80,
        };
      case 'exited':
        return { message: 'Native host has exited.', afterMs: 300 };
      case 'crash':
        return this.connections === 1
          ? { message: 'Native host has exited.', afterMs: 8000 }
          : null;
      default:
        return null;
    }
  }

  async handle(request: HelperRequest): Promise<HelperResponse> {
    try {
      return { id: request.id, result: await this.dispatch(request) };
    } catch (error) {
      const code = error instanceof HelperError ? error.code : 'INTERNAL';
      const message = error instanceof Error ? error.message : String(error);
      return { id: request.id, error: { code, message } };
    }
  }

  private async dispatch(request: HelperRequest): Promise<unknown> {
    const { scenario } = this.options;
    switch (request.type) {
      case 'ping':
        await delay(scenario === 'slow' ? 2500 : 40);
        return {
          version: scenario === 'version-mismatch' ? '0.0.9' : MOCK_VERSION,
          protocolVersion: scenario === 'incompatible' ? PROTOCOL_VERSION + 1 : PROTOCOL_VERSION,
          node: '24.11.1',
        };

      case 'scan': {
        const durationMs = scenario === 'slow' ? 1800 : 60 + Math.round(Math.random() * 90);
        await delay(durationMs);
        if (scenario === 'scan-error') {
          throw new HelperError('INTERNAL', '/usr/sbin/lsof failed: Command timed out');
        }
        const ports = this.servers
          .filter((server) => isPortInRanges(server.port, request.params.portRanges))
          .map((server) => toPortInfo(server, this.startedAtOf(server)));
        return { ports, scannedAt: Date.now(), durationMs };
      }

      case 'killPlan': {
        await delay(250);
        const { port, pid } = request.params;
        const server = this.servers.find((s) => s.port === port && s.pid === pid);
        if (!server)
          throw new HelperError('NOT_IN_LAST_SCAN', `Port ${port} ist nicht mehr aktiv.`);
        if (server.stoppable === false) {
          throw new HelperError('NOT_STOPPABLE', `${server.processName} wird nicht gestoppt.`);
        }
        const together = server.group
          ? this.servers.filter((s) => s.group === server.group)
          : [server];
        const runnerPid = server.pid - 2;
        const processes: PlannedProcess[] = [
          {
            pid: runnerPid,
            ppid: 700,
            name: 'node',
            commandLine: server.runner ?? 'npm run dev',
            depth: 0,
          },
          {
            pid: runnerPid + 1,
            ppid: runnerPid,
            name: 'sh',
            commandLine: `sh -c ${server.commandLine.split('/').pop() ?? 'node'}`,
            depth: 1,
          },
          ...together.map((s) => ({
            pid: s.pid,
            ppid: runnerPid + 1,
            name: s.processName ?? 'node',
            commandLine: s.commandLine,
            depth: 2,
          })),
        ];
        const plan: KillPlan = {
          planId: crypto.randomUUID(),
          port,
          processes,
          alsoStopsPorts: together.filter((s) => s !== server).map((s) => s.port),
        };
        this.plans.set(plan.planId, { plan, servers: together });
        return plan;
      }

      case 'kill': {
        const entry = this.plans.get(request.params.planId);
        if (!entry) throw new HelperError('PLAN_EXPIRED', 'Der Stopp-Plan ist abgelaufen.');
        this.plans.delete(request.params.planId);
        await delay(900);
        this.servers = this.servers.filter((server) => !entry.servers.includes(server));
        log(`Gestoppt: Port ${[entry.plan.port, ...entry.plan.alsoStopsPorts].join(', ')}`);
        return {
          killedPids: entry.plan.processes.map((p) => p.pid),
          survivingPids: [],
          forced: false,
          portFree: true,
        };
      }

      case 'openFolder':
        await delay(50);
        log(`Ordner öffnen (${request.params.app}): ${request.params.path}`);
        return { openedWith: request.params.app };

      default:
        throw new HelperError('UNKNOWN_TYPE', 'Unbekannte Anfrage.');
    }
  }
}

function createStorageArea(
  area: 'local' | 'session',
  onChanged: MockEvent<[Record<string, chrome.storage.StorageChange>, string]>,
) {
  const persistKey = `localwho-mock:${area}`;
  let data: Record<string, unknown> =
    area === 'local'
      ? (JSON.parse(localStorage.getItem(persistKey) ?? '{}') as Record<string, unknown>)
      : {};

  const commit = (
    next: Record<string, unknown>,
    changes: Record<string, chrome.storage.StorageChange>,
  ) => {
    data = next;
    if (area === 'local') localStorage.setItem(persistKey, JSON.stringify(data));
    if (Object.keys(changes).length) onChanged.emit(changes, area);
  };

  return {
    get(
      keys?: string | string[] | Record<string, unknown> | null,
    ): Promise<Record<string, unknown>> {
      const pick = (key: string, fallback?: unknown): [string, unknown][] =>
        key in data
          ? [[key, structuredClone(data[key])]]
          : fallback === undefined
            ? []
            : [[key, fallback]];
      if (keys === null || keys === undefined) return Promise.resolve(structuredClone(data));
      if (typeof keys === 'string') return Promise.resolve(Object.fromEntries(pick(keys)));
      if (Array.isArray(keys))
        return Promise.resolve(Object.fromEntries(keys.flatMap((k) => pick(k))));
      return Promise.resolve(
        Object.fromEntries(Object.entries(keys).flatMap(([k, fallback]) => pick(k, fallback))),
      );
    },
    set(items: Record<string, unknown>): Promise<void> {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data[key], newValue: structuredClone(value) };
      }
      commit({ ...data, ...structuredClone(items) }, changes);
      return Promise.resolve();
    },
    remove(keys: string | string[]): Promise<void> {
      const next = { ...data };
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        if (!(key in next)) continue;
        changes[key] = { oldValue: next[key] };
        delete next[key];
      }
      commit(next, changes);
      return Promise.resolve();
    },
  };
}

/**
 * Installs a fake `chrome` global with just the APIs the side panel uses, so the panel runs in
 * a normal browser tab with hot reload and without the helper.
 */
export function installChromeMock(helper: MockHelper, options: MockOptions): void {
  const runtimeMessages = new MockEvent<[unknown, unknown, (response?: unknown) => void]>();
  const storageChanged = new MockEvent<[Record<string, chrome.storage.StorageChange>, string]>();
  const permissionAdded = new MockEvent<[chrome.permissions.Permissions]>();
  const permissionRemoved = new MockEvent<[chrome.permissions.Permissions]>();
  let captureGranted = options.permission;

  const runtime = {
    id: EXTENSION_ID,
    lastError: undefined as { message: string } | undefined,
    getManifest: () => ({ manifest_version: 3, name: 'localWho', version: MOCK_VERSION }),
    getURL: (path: string) => `/${path}`,
    onMessage: runtimeMessages,

    connectNative(name: string) {
      const onMessage = new MockEvent<[HelperResponse]>();
      const onDisconnect = new MockEvent<[]>();
      let connected = true;
      const drop = (message: string): void => {
        if (!connected) return;
        connected = false;
        runtime.lastError = { message };
        onDisconnect.emit();
        runtime.lastError = undefined;
      };
      const failure = name === HOST_NAME ? helper.connectionFailure() : null;
      // A host that cannot start never answers; only `crash` works for a while first.
      const silent = failure !== null && options.scenario !== 'crash';
      if (name !== HOST_NAME) setTimeout(() => drop('Specified native messaging host not found.'));
      else if (failure) setTimeout(() => drop(failure.message), failure.afterMs);

      return {
        name,
        onMessage,
        onDisconnect,
        postMessage(message: HelperRequest): void {
          if (!connected) throw new Error('Attempting to use a disconnected port object');
          if (silent) return;
          void helper.handle(message).then((response) => connected && onMessage.emit(response));
        },
        disconnect(): void {
          connected = false;
        },
      };
    },

    sendNativeMessage: (_name: string, message: HelperRequest) => helper.handle(message),

    async sendMessage(message: RuntimeMessage): Promise<unknown> {
      if (message.type === 'cleanup-previews') {
        const { retentionDays } = await loadSettings();
        const removed = await cleanupPreviews(retentionDays);
        log(`Vorschauen bereinigt: ${removed} entfernt`);
        return undefined;
      }
      if (message.type === 'capture-now') {
        const server = helper.serverOnPort(message.port);
        if (!captureGranted) return { ok: false, reason: 'no-permission' } satisfies CaptureOutcome;
        if (!server?.screenshot) {
          log(`Vorschau für Port ${message.port}: kein Tab offen (Mock)`);
          return { ok: false, reason: 'tab-not-visible' } satisfies CaptureOutcome;
        }
        const stamp = new Date().toLocaleTimeString('de-CH');
        const appKey = await storePreview(server, helper.startedAtOf(server), Date.now(), stamp);
        if (appKey) runtimeMessages.emit({ type: 'preview-updated', appKey }, {}, () => {});
        log(`Vorschau aktualisiert: Port ${message.port}`);
        return { ok: true } satisfies CaptureOutcome;
      }
      return undefined;
    },
  };

  const permissions = {
    contains: () => Promise.resolve(captureGranted),
    request: () => {
      captureGranted = true;
      log('Berechtigung <all_urls> erteilt');
      permissionAdded.emit({ origins: ['<all_urls>'] });
      return Promise.resolve(true);
    },
    remove: () => {
      captureGranted = false;
      permissionRemoved.emit({ origins: ['<all_urls>'] });
      return Promise.resolve(true);
    },
    onAdded: permissionAdded,
    onRemoved: permissionRemoved,
  };

  const tabs = {
    query: () => Promise.resolve([]),
    update: () => Promise.resolve({}),
    create: (props: { url?: string }) => {
      log(`Neuer Tab: ${props.url ?? ''}`);
      return Promise.resolve({ id: 1, windowId: 1, ...props });
    },
  };

  const windows = {
    WINDOW_ID_NONE: -1,
    getCurrent: () => Promise.resolve({ id: 1, focused: true }),
    update: () => Promise.resolve({ id: 1 }),
  };

  const mock = {
    runtime,
    storage: {
      local: createStorageArea('local', storageChanged),
      session: createStorageArea('session', storageChanged),
      onChanged: storageChanged,
    },
    permissions,
    tabs,
    windows,
  };

  // Regular pages in Chrome already have a (mostly empty) `chrome` object.
  Object.defineProperty(globalThis, 'chrome', { value: mock, configurable: true, writable: true });
}
