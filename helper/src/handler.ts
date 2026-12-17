import { randomUUID } from 'node:crypto';
import {
  MIN_NODE_MAJOR,
  PROTOCOL_VERSION,
  isValidPortRanges,
  type EditorApp,
  type ErrorCode,
  type HelperResponse,
  type KillPlan,
  type KillResult,
  type PingResult,
  type PortInfo,
  type RequestMap,
  type ScanResult,
} from '@localwho/shared';
import { run } from './exec.ts';
import { ancestorsOf, planKillTree, terminate } from './kill.ts';
import { readCwds } from './os/lsof.ts';
import { readProcesses } from './os/ps.ts';
import { Scanner } from './scanner.ts';
import { VERSION } from './version.ts';

export class HelperError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface StoredPlan {
  port: number;
  listener: { pid: number; startedAt: number };
  processes: { pid: number; startedAt: number }[];
  createdAt: number;
}

const PLAN_TTL_MS = 2 * 60_000;

const EDITOR_APPS: Record<Exclude<EditorApp, 'finder'>, string> = {
  vscode: 'Visual Studio Code',
  cursor: 'Cursor',
  webstorm: 'WebStorm',
  zed: 'Zed',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requirePositiveInt(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    throw new HelperError('BAD_REQUEST', `«${name}» muss eine positive Ganzzahl sein.`);
  }
  return value as number;
}

export class Helper {
  private readonly scanner = new Scanner();
  private readonly plans = new Map<string, StoredPlan>();
  /** Whitelist for kill and openFolder: only what the last scan reported. */
  private lastScan: ScanResult | null = null;

  async handle(message: unknown): Promise<HelperResponse> {
    const id = isRecord(message) && typeof message.id === 'number' ? message.id : -1;
    try {
      return { id, result: await this.dispatch(message) };
    } catch (error) {
      if (error instanceof HelperError) {
        return { id, error: { code: error.code, message: error.message } };
      }
      return {
        id,
        error: {
          code: 'INTERNAL',
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  private async dispatch(message: unknown): Promise<unknown> {
    if (!isRecord(message) || typeof message.type !== 'string') {
      throw new HelperError('BAD_REQUEST', 'Ungültige Nachricht.');
    }
    if (process.platform !== 'darwin') {
      throw new HelperError('UNSUPPORTED_PLATFORM', 'localWho unterstützt nur macOS.');
    }
    const nodeMajor = Number(process.versions.node.split('.')[0]);
    if (nodeMajor < MIN_NODE_MAJOR && message.type !== 'ping') {
      throw new HelperError(
        'NODE_TOO_OLD',
        `Der Helper braucht Node ${MIN_NODE_MAJOR} oder neuer, läuft aber mit ${process.versions.node}.`,
      );
    }
    const params = isRecord(message.params) ? message.params : {};

    switch (message.type) {
      case 'ping':
        return this.ping();
      case 'scan':
        return this.scan(params);
      case 'killPlan':
        return this.killPlan(params);
      case 'kill':
        return this.kill(params);
      case 'openFolder':
        return this.openFolder(params);
      default:
        throw new HelperError('UNKNOWN_TYPE', `Unbekannter Request-Typ «${message.type}».`);
    }
  }

  ping(): PingResult {
    return { version: VERSION, protocolVersion: PROTOCOL_VERSION, node: process.versions.node };
  }

  async scan(params: Record<string, unknown>): Promise<RequestMap['scan']['result']> {
    if (!isValidPortRanges(params.portRanges)) {
      throw new HelperError('BAD_REQUEST', '«portRanges» ist ungültig.');
    }
    const { result } = await this.scanner.scan({
      portRanges: params.portRanges,
      probeProtocol: params.probeProtocol !== false,
    });
    this.lastScan = result;
    return result;
  }

  private findInLastScan(port: number, pid: number): PortInfo {
    const info = this.lastScan?.ports.find((p) => p.port === port && p.pid === pid);
    if (!info) {
      throw new HelperError(
        'NOT_IN_LAST_SCAN',
        `PID ${pid} auf Port ${port} stammt nicht aus dem letzten Scan.`,
      );
    }
    return info;
  }

  async killPlan(params: Record<string, unknown>): Promise<KillPlan> {
    const port = requirePositiveInt(params.port, 'port');
    const pid = requirePositiveInt(params.pid, 'pid');
    const info = this.findInLastScan(port, pid);
    if (!info.stoppable) {
      throw new HelperError(
        'NOT_STOPPABLE',
        `«${info.processName}» ist kein Dev-Server-Prozess und wird nicht beendet.`,
      );
    }

    const table = await readProcesses();
    const listener = table.get(pid);
    if (!listener || listener.startedAt !== info.startedAt) {
      throw new HelperError('NOT_IN_LAST_SCAN', `PID ${pid} läuft nicht mehr.`);
    }
    const excludedPids = new Set([process.pid, ...ancestorsOf(process.pid, table)]);
    const cwds = await readCwds([pid, ...ancestorsOf(pid, table)]);
    const tree = planKillTree({
      listenerPid: pid,
      repoRoot: info.repo?.root ?? null,
      table,
      cwds,
      uid: listener.uid,
      excludedPids,
    });
    if (!tree) throw new HelperError('NOT_STOPPABLE', `PID ${pid} kann nicht beendet werden.`);

    const planned = new Set(tree.processes.map((p) => p.pid));
    const alsoStopsPorts = [
      ...new Set(
        (this.lastScan?.ports ?? [])
          .filter((p) => p.port !== port && planned.has(p.pid))
          .map((p) => p.port),
      ),
    ].sort((a, b) => a - b);

    this.pruneExpiredPlans();
    const planId = randomUUID();
    this.plans.set(planId, {
      port,
      listener: { pid, startedAt: listener.startedAt },
      processes: tree.processes.map((p) => ({
        pid: p.pid,
        startedAt: table.get(p.pid)?.startedAt ?? 0,
      })),
      createdAt: Date.now(),
    });
    return { planId, port, processes: tree.processes, alsoStopsPorts };
  }

  async kill(params: Record<string, unknown>): Promise<KillResult> {
    if (typeof params.planId !== 'string') {
      throw new HelperError('BAD_REQUEST', '«planId» fehlt.');
    }
    this.pruneExpiredPlans();
    const plan = this.plans.get(params.planId);
    if (!plan) {
      throw new HelperError(
        'PLAN_EXPIRED',
        'Die Bestätigung ist abgelaufen. Bitte erneut stoppen.',
      );
    }
    this.plans.delete(params.planId);
    const info = this.findInLastScan(plan.port, plan.listener.pid);
    if (info.startedAt !== plan.listener.startedAt) {
      throw new HelperError('NOT_IN_LAST_SCAN', 'Der Prozess wurde inzwischen neu gestartet.');
    }

    // Re-check start times right before signalling: a PID reused by another process is skipped.
    const current = await readProcesses(plan.processes.map((p) => p.pid));
    const pids = plan.processes
      .filter((p) => current.get(p.pid)?.startedAt === p.startedAt)
      .map((p) => p.pid);
    return terminate(pids, plan.port);
  }

  async openFolder(params: Record<string, unknown>): Promise<{ openedWith: EditorApp }> {
    const path = params.path;
    const app = params.app;
    if (typeof path !== 'string' || typeof app !== 'string') {
      throw new HelperError('BAD_REQUEST', '«path» und «app» sind nötig.');
    }
    const known = (this.lastScan?.ports ?? []).some(
      (p) => p.repo?.root === path || p.cwd === path || p.packageDir === path,
    );
    if (!known) {
      throw new HelperError('NOT_IN_LAST_SCAN', 'Dieser Ordner stammt nicht aus dem letzten Scan.');
    }
    if (app in EDITOR_APPS) {
      const appName = EDITOR_APPS[app as keyof typeof EDITOR_APPS];
      const { code } = await run('/usr/bin/open', ['-a', appName, path]);
      if (code === 0) return { openedWith: app as EditorApp };
    }
    await run('/usr/bin/open', [path]);
    return { openedWith: 'finder' };
  }

  private pruneExpiredPlans(): void {
    const now = Date.now();
    for (const [id, plan] of this.plans) {
      if (now - plan.createdAt > PLAN_TTL_MS) this.plans.delete(id);
    }
  }
}
