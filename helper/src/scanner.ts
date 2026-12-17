import {
  isPortInRanges,
  type Framework,
  type ListenAddress,
  type PortInfo,
  type Protocol,
  type RepoInfo,
  type ScanParams,
  type ScanResult,
} from '@localwho/shared';
import { detectFramework } from './framework.ts';
import { LOCAL_BIND_HOSTS, listListeners, readCwds } from './os/lsof.ts';
import { readProcesses, type ProcessEntry } from './os/ps.ts';
import { findPackage, findRepoRoot, readGitInfo } from './repo.ts';
import { probeTls } from './tls-probe.ts';

/** Listeners that may be stopped. Docker, VS Code port forwarding & co. are never offered. */
export const STOPPABLE_RUNTIMES: ReadonlySet<string> = new Set(['node', 'bun', 'deno']);

interface Enrichment {
  cwd: string | null;
  repo: RepoInfo | null;
  packageName: string | null;
  packageDir: string | null;
  framework: Framework;
  tool: string | null;
}

const processKey = (proc: Pick<ProcessEntry, 'pid' | 'startedAt'>): string =>
  `${proc.pid}@${proc.startedAt}`;

export function enrich(cwd: string | null, commandLine: string): Enrichment {
  let repo: RepoInfo | null = null;
  let pkg: ReturnType<typeof findPackage> = null;
  try {
    const root = cwd ? findRepoRoot(cwd) : null;
    if (root) repo = { root, ...readGitInfo(root) };
    pkg = cwd ? findPackage(cwd, root) : null;
  } catch {
    // Unreadable folders: show the port anyway, just without repo details.
  }
  const { framework, tool } = detectFramework(commandLine, pkg?.dependencies ?? null);
  return {
    cwd,
    repo,
    packageName: pkg?.name ?? null,
    packageDir: pkg?.dir ?? null,
    framework,
    tool,
  };
}

function probeHost(addresses: readonly ListenAddress[]): string {
  return addresses.some((a) => a.host === '127.0.0.1' || a.host === '0.0.0.0')
    ? '127.0.0.1'
    : '::1';
}

export interface ScanSnapshot {
  result: ScanResult;
  processes: Map<number, ProcessEntry>;
}

/**
 * Keeps per-process caches between polls: git and file system lookups and the TLS probe only
 * run once per process (PID + start time).
 */
export class Scanner {
  private enrichments = new Map<string, Enrichment>();
  private protocols = new Map<string, Protocol>();

  async scan(params: ScanParams): Promise<ScanSnapshot> {
    const startedAt = performance.now();
    const listeners = (await listListeners()).filter(
      (l) => LOCAL_BIND_HOSTS.has(l.host) && isPortInRanges(l.port, params.portRanges),
    );

    const groups = new Map<string, { port: number; pid: number; addresses: ListenAddress[] }>();
    const pidsByPort = new Map<number, Set<number>>();
    for (const listener of listeners) {
      const key = `${listener.port}/${listener.pid}`;
      const group = groups.get(key) ?? { port: listener.port, pid: listener.pid, addresses: [] };
      if (!group.addresses.some((a) => a.host === listener.host)) {
        group.addresses.push({ host: listener.host, family: listener.family });
      }
      groups.set(key, group);
      pidsByPort.set(listener.port, (pidsByPort.get(listener.port) ?? new Set()).add(listener.pid));
    }

    const pids = [...new Set(listeners.map((l) => l.pid))];
    const processes = await readProcesses(pids);

    const unknown = [...processes.values()].filter((p) => !this.enrichments.has(processKey(p)));
    const cwds = await readCwds(unknown.map((p) => p.pid));
    for (const proc of unknown) {
      this.enrichments.set(processKey(proc), enrich(cwds.get(proc.pid) ?? null, proc.command));
    }

    const probe = params.probeProtocol ?? true;
    await Promise.all(
      [...groups.values()].map(async (group) => {
        const proc = processes.get(group.pid);
        if (!proc || !probe) return;
        const key = `${processKey(proc)}:${group.port}`;
        if (this.protocols.has(key)) return;
        const isTls = await probeTls(group.port, probeHost(group.addresses));
        this.protocols.set(key, isTls ? 'https' : 'http');
      }),
    );

    const ports: PortInfo[] = [];
    const seen = new Set<string>();
    for (const group of groups.values()) {
      const proc = processes.get(group.pid);
      const info = proc && this.enrichments.get(processKey(proc));
      if (!proc || !info) continue;
      const protocolKey = `${processKey(proc)}:${group.port}`;
      seen.add(processKey(proc));
      seen.add(protocolKey);
      ports.push({
        port: group.port,
        addresses: group.addresses,
        sharedPort: (pidsByPort.get(group.port)?.size ?? 0) > 1,
        pid: proc.pid,
        ppid: proc.ppid,
        processName: proc.name,
        commandLine: proc.command,
        startedAt: proc.startedAt,
        ...info,
        protocol: this.protocols.get(protocolKey) ?? 'http',
        stoppable: STOPPABLE_RUNTIMES.has(proc.name),
      });
    }

    for (const key of this.enrichments.keys()) if (!seen.has(key)) this.enrichments.delete(key);
    for (const key of this.protocols.keys()) if (!seen.has(key)) this.protocols.delete(key);

    ports.sort((a, b) => a.port - b.port || a.pid - b.pid);
    return {
      result: {
        ports,
        scannedAt: Date.now(),
        durationMs: Math.round(performance.now() - startedAt),
      },
      processes,
    };
  }
}
