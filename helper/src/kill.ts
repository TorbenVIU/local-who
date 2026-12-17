import type { KillResult, PlannedProcess } from '@localwho/shared';
import { sleep } from './exec.ts';
import { isPortListening } from './os/lsof.ts';
import { aliveAmong, type ProcessEntry, type ProcessTable } from './os/ps.ts';

/** Package managers and runtimes: the chain may climb through them up to the process the user started. */
export const PACKAGE_RUNNERS: ReadonlySet<string> = new Set([
  'node',
  'npm',
  'npx',
  'pnpm',
  'pnpx',
  'yarn',
  'bun',
  'bunx',
  'deno',
  'gulp',
  'heft',
]);

const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh']);

/**
 * `sh -c "next dev"` as spawned by npm for package scripts. Interactive shells (`-zsh`,
 * `/bin/zsh -il`) do not match and therefore end the chain.
 */
export function isScriptShell(proc: Pick<ProcessEntry, 'name' | 'command'>): boolean {
  if (!SHELLS.has(proc.name.replace(/^-/, ''))) return false;
  return /^\S+\s+-[a-zA-Z]*c[a-zA-Z]*(\s|$)/.test(proc.command);
}

export interface KillPlanInput {
  listenerPid: number;
  repoRoot: string | null;
  table: ProcessTable;
  cwds: ReadonlyMap<number, string>;
  uid: number;
  /** The helper itself and its ancestors (Chrome). Never part of a plan. */
  excludedPids: ReadonlySet<number>;
}

export interface PlannedTree {
  rootPid: number;
  processes: PlannedProcess[];
}

/**
 * Finds the topmost process that belongs to the dev server and collects its tree.
 *
 * From the listener the chain climbs while the parent is a package runner of the same user
 * whose cwd lies inside the repo. A script shell is crossed only if a package runner sits above
 * it. Interactive shells, terminals and editors end the chain, so the terminal stays open.
 */
export function planKillTree(input: KillPlanInput): PlannedTree | null {
  const { table, cwds, uid, excludedPids, repoRoot } = input;
  const listener = table.get(input.listenerPid);
  if (!listener || listener.uid !== uid || excludedPids.has(listener.pid)) return null;

  const eligible = (proc: ProcessEntry | undefined): proc is ProcessEntry =>
    !!proc && proc.pid > 1 && proc.uid === uid && !excludedPids.has(proc.pid);
  const inRepo = (pid: number): boolean => {
    const cwd = cwds.get(pid);
    return !!repoRoot && !!cwd && (cwd === repoRoot || cwd.startsWith(`${repoRoot}/`));
  };
  const isRunner = (proc: ProcessEntry): boolean => PACKAGE_RUNNERS.has(proc.name);

  let root = listener;
  while (repoRoot) {
    const parent = table.get(root.ppid);
    if (!eligible(parent) || !inRepo(parent.pid)) break;
    if (isRunner(parent)) {
      root = parent;
      continue;
    }
    if (isScriptShell(parent)) {
      const grandparent = table.get(parent.ppid);
      if (eligible(grandparent) && isRunner(grandparent) && inRepo(grandparent.pid)) {
        root = grandparent;
        continue;
      }
    }
    break;
  }

  const children = new Map<number, ProcessEntry[]>();
  for (const proc of table.values()) {
    const siblings = children.get(proc.ppid) ?? [];
    siblings.push(proc);
    children.set(proc.ppid, siblings);
  }

  const processes: PlannedProcess[] = [];
  const included = new Set<number>();
  const add = (proc: ProcessEntry, depth: number): void => {
    included.add(proc.pid);
    processes.push({
      pid: proc.pid,
      ppid: proc.ppid,
      name: proc.name,
      commandLine: proc.command,
      depth,
    });
  };
  const visit = (proc: ProcessEntry, depth: number): void => {
    if (included.has(proc.pid) || !eligible(proc)) return;
    add(proc, depth);
    for (const child of (children.get(proc.pid) ?? []).sort((a, b) => a.pid - b.pid)) {
      visit(child, depth + 1);
    }
  };
  visit(root, 0);

  // A job started from an interactive shell is its own process group, exactly what Ctrl+C
  // would hit. This also catches members that were re-parented after their parent died.
  if (root.pgid === root.pid && isRunner(root)) {
    for (const proc of table.values()) {
      if (proc.pgid === root.pgid && !included.has(proc.pid) && eligible(proc)) add(proc, 1);
    }
  }

  return { rootPid: root.pid, processes };
}

/** All ancestors of a PID up to launchd, nearest first. */
export function ancestorsOf(pid: number, table: ProcessTable): number[] {
  const result: number[] = [];
  let current = table.get(pid);
  while (current && current.ppid > 1 && !result.includes(current.ppid)) {
    result.push(current.ppid);
    current = table.get(current.ppid);
  }
  return result;
}

function signal(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(pid, sig);
  } catch {
    // Already gone.
  }
}

/** SIGTERM to the whole tree, SIGKILL after 5 s for whatever is still alive. */
export async function terminate(
  pids: readonly number[],
  port: number,
  graceMs = 5000,
): Promise<KillResult> {
  for (const pid of pids) signal(pid, 'SIGTERM');

  let alive = await aliveAmong(pids);
  const deadline = Date.now() + graceMs;
  while (alive.size > 0 && Date.now() < deadline) {
    await sleep(150);
    alive = await aliveAmong([...alive]);
  }

  const forced = alive.size > 0;
  if (forced) {
    for (const pid of alive) signal(pid, 'SIGKILL');
    await sleep(300);
    alive = await aliveAmong([...alive]);
  }

  let portFree = false;
  for (let attempt = 0; attempt < 10 && !portFree; attempt++) {
    portFree = !(await isPortListening(port));
    if (!portFree) await sleep(150);
  }

  return {
    killedPids: pids.filter((pid) => !alive.has(pid)),
    survivingPids: [...alive],
    forced,
    portFree,
  };
}
