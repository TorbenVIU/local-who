import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ancestorsOf, isScriptShell, planKillTree, type KillPlanInput } from '../src/kill.ts';
import type { ProcessEntry, ProcessTable } from '../src/os/ps.ts';

const UID = 501;
const REPO = '/Users/me/Projects/app';

function table(entries: Partial<ProcessEntry>[]): ProcessTable {
  return new Map(
    entries.map((entry) => [
      entry.pid ?? 0,
      {
        pid: 0,
        ppid: 1,
        pgid: entry.pid ?? 0,
        uid: UID,
        startedAt: 1,
        name: 'node',
        command: 'node',
        ...entry,
      },
    ]),
  );
}

function plan(overrides: Partial<KillPlanInput> & Pick<KillPlanInput, 'table'>): number[] | null {
  const result = planKillTree({
    listenerPid: 50,
    repoRoot: REPO,
    cwds: new Map(),
    uid: UID,
    excludedPids: new Set(),
    ...overrides,
  });
  return result ? result.processes.map((p) => p.pid) : null;
}

describe('planKillTree', () => {
  // Terminal (Terminal.app) → -zsh → npm run dev → sh -c "next dev" → next dev → next-server
  const terminalJob = table([
    {
      pid: 10,
      ppid: 1,
      name: 'Terminal',
      command: '/System/Applications/Utilities/Terminal.app/x',
    },
    { pid: 20, ppid: 10, name: 'zsh', command: '-zsh' },
    { pid: 30, ppid: 20, pgid: 30, name: 'node', command: 'npm run dev' },
    { pid: 40, ppid: 30, pgid: 30, name: 'sh', command: 'sh -c next dev' },
    { pid: 45, ppid: 40, pgid: 30, name: 'node', command: 'node /x/node_modules/.bin/next dev' },
    { pid: 50, ppid: 45, pgid: 30, name: 'node', command: 'next-server (v15.5.29)' },
    { pid: 60, ppid: 50, pgid: 30, name: 'node', command: 'node worker.js' },
  ]);
  const inRepo = new Map([
    [20, REPO],
    [30, REPO],
    [40, REPO],
    [45, REPO],
    [50, REPO],
  ]);

  it('climbs through npm and its script shell, but never into the interactive shell', () => {
    assert.deepEqual(plan({ table: terminalJob, cwds: inRepo }), [30, 40, 45, 50, 60]);
  });

  it('reports the root and depths', () => {
    const result = planKillTree({
      listenerPid: 50,
      repoRoot: REPO,
      table: terminalJob,
      cwds: inRepo,
      uid: UID,
      excludedPids: new Set(),
    });
    assert.equal(result?.rootPid, 30);
    assert.deepEqual(
      result?.processes.map((p) => p.depth),
      [0, 1, 2, 3, 4],
    );
  });

  it('stops at a parent outside the repo', () => {
    const cwds = new Map([...inRepo, [30, '/Users/me/Projects/other']]);
    assert.deepEqual(plan({ table: terminalJob, cwds }), [45, 50, 60]);
  });

  it('only stops the listener tree when the repo is unknown', () => {
    assert.deepEqual(plan({ table: terminalJob, cwds: inRepo, repoRoot: null }), [50, 60]);
  });

  it('does not cross a script shell whose parent is no package runner', () => {
    // VS Code task: Code Helper → zsh -c "npm run dev" → npm → node
    const vsCodeTask = table([
      { pid: 10, ppid: 1, name: 'Code Helper (Pl', command: 'Code Helper (Plugin)' },
      { pid: 20, ppid: 10, pgid: 20, name: 'zsh', command: '/bin/zsh -c npm run dev' },
      { pid: 30, ppid: 20, pgid: 20, name: 'node', command: 'npm run dev' },
      { pid: 50, ppid: 30, pgid: 20, name: 'node', command: 'node /x/node_modules/.bin/vite' },
    ]);
    const cwds = new Map([
      [20, REPO],
      [30, REPO],
      [50, REPO],
    ]);
    assert.deepEqual(plan({ table: vsCodeTask, cwds }), [30, 50]);
  });

  it('stops at the shell even if a node process outside the repo sits above it', () => {
    // An agent (node, cwd elsewhere) → zsh -c → npm → vite
    const agent = table([
      { pid: 10, ppid: 1, name: 'node', command: 'node agent.js' },
      { pid: 20, ppid: 10, name: 'zsh', command: '/bin/zsh -c npm run dev' },
      { pid: 30, ppid: 20, pgid: 20, name: 'node', command: 'npm run dev' },
      { pid: 50, ppid: 30, pgid: 20, name: 'node', command: 'vite' },
    ]);
    const cwds = new Map([
      [10, '/Users/me/elsewhere'],
      [20, REPO],
      [30, REPO],
      [50, REPO],
    ]);
    assert.deepEqual(plan({ table: agent, cwds }), [30, 50]);
  });

  it('adds re-parented members of the job process group', () => {
    const orphaned = table([
      ...terminalJob.values(),
      { pid: 70, ppid: 1, pgid: 30, name: 'node', command: 'esbuild --service' },
    ]);
    assert.deepEqual(plan({ table: orphaned, cwds: inRepo }), [30, 40, 45, 50, 60, 70]);
  });

  it('never includes other users or excluded processes', () => {
    const mixed = table([
      ...terminalJob.values(),
      { pid: 61, ppid: 50, pgid: 30, uid: 0, name: 'node', command: 'root child' },
    ]);
    assert.deepEqual(plan({ table: mixed, cwds: inRepo, excludedPids: new Set([45]) }), [50, 60]);
  });

  it('rejects a listener of another user', () => {
    const foreign = table([{ pid: 50, uid: 0 }]);
    assert.equal(plan({ table: foreign }), null);
  });
});

describe('helpers', () => {
  it('recognizes script shells only', () => {
    assert.equal(isScriptShell({ name: 'sh', command: 'sh -c next dev' }), true);
    assert.equal(isScriptShell({ name: 'zsh', command: '/bin/zsh -lc npm run dev' }), true);
    assert.equal(isScriptShell({ name: 'zsh', command: '-zsh' }), false);
    assert.equal(isScriptShell({ name: 'zsh', command: '/bin/zsh -il' }), false);
    assert.equal(isScriptShell({ name: 'node', command: 'node -c x' }), false);
  });

  it('lists ancestors nearest first', () => {
    const t = table([
      { pid: 2, ppid: 1 },
      { pid: 3, ppid: 2 },
      { pid: 4, ppid: 3 },
    ]);
    assert.deepEqual(ancestorsOf(4, t), [3, 2]);
  });
});
