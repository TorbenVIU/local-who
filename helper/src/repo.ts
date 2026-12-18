import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** Walks up to the first folder containing `.git` (a directory, or a file for worktrees/submodules). */
export function findRepoRoot(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** Resolves the git dir and the common dir (where `config` lives for worktrees). */
export function resolveGitDirs(repoRoot: string): { gitDir: string; commonDir: string } | null {
  const dotGit = join(repoRoot, '.git');
  let gitDir: string;
  try {
    if (statSync(dotGit).isDirectory()) {
      gitDir = dotGit;
    } else {
      const match = /^gitdir:\s*(.+)$/m.exec(readText(dotGit) ?? '');
      if (!match?.[1]) return null;
      gitDir = resolve(repoRoot, match[1].trim());
    }
  } catch {
    return null;
  }
  const commonDirFile = readText(join(gitDir, 'commondir'));
  const commonDir = commonDirFile ? resolve(gitDir, commonDirFile.trim()) : gitDir;
  return { gitDir, commonDir };
}

export function parseHead(head: string): string | null {
  const trimmed = head.trim();
  const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(trimmed);
  if (ref?.[1]) return ref[1];
  if (/^[0-9a-f]{40,64}$/.test(trimmed)) return trimmed.slice(0, 7);
  return null;
}

export function parseRemoteUrl(config: string, remote = 'origin'): string | null {
  let inSection = false;
  for (const rawLine of config.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const section = /^\[\s*([^\s\]]+)(?:\s+"([^"]*)")?\s*\]$/.exec(line);
    if (section) {
      inSection = section[1]?.toLowerCase() === 'remote' && section[2] === remote;
      continue;
    }
    if (!inSection) continue;
    const entry = /^url\s*=\s*(.+)$/i.exec(line);
    if (entry?.[1]) return entry[1].trim().replace(/^"(.*)"$/, '$1');
  }
  return null;
}

/**
 * Reduces a remote URL to `host/path` without scheme, credentials and `.git`, for HTTPS and
 * SSH remotes alike (`git@github.com:org/repo.git` → `github.com/org/repo`).
 */
export function describeRemote(url: string): string | null {
  let value = url.trim();
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(value);
  if (scp && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `${scp[1]}/${scp[2]}`;
  } else {
    try {
      const parsed = new URL(value);
      value = `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}${decodeURIComponent(parsed.pathname)}`;
    } catch {
      return null;
    }
  }
  value = value
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .replace(/^ssh\.dev\.azure\.com\/v3\//, 'dev.azure.com/');
  return value || null;
}

export interface GitInfo {
  name: string;
  branch: string | null;
  remote: string | null;
}

export function readGitInfo(repoRoot: string): GitInfo {
  const dirs = resolveGitDirs(repoRoot);
  const head = dirs ? readText(join(dirs.gitDir, 'HEAD')) : null;
  const config = dirs ? readText(join(dirs.commonDir, 'config')) : null;
  const remoteUrl = config ? parseRemoteUrl(config) : null;
  return {
    name: basename(repoRoot),
    branch: head ? parseHead(head) : null,
    remote: remoteUrl ? describeRemote(remoteUrl) : null,
  };
}

export interface PackageInfo {
  dir: string;
  name: string | null;
  dependencies: Set<string>;
}

/** Nearest package.json from `start` upwards, not leaving `stopAt` when given. */
export function findPackage(start: string, stopAt: string | null): PackageInfo | null {
  let dir = resolve(start);
  for (;;) {
    const text = readText(join(dir, 'package.json'));
    if (text !== null) {
      try {
        const json = JSON.parse(text) as {
          name?: unknown;
          dependencies?: Record<string, unknown>;
          devDependencies?: Record<string, unknown>;
        };
        return {
          dir,
          name: typeof json.name === 'string' && json.name ? json.name : null,
          dependencies: new Set([
            ...Object.keys(json.dependencies ?? {}),
            ...Object.keys(json.devDependencies ?? {}),
          ]),
        };
      } catch {
        return { dir, name: null, dependencies: new Set() };
      }
    }
    const parent = dirname(dir);
    if (dir === stopAt || parent === dir) return null;
    dir = parent;
  }
}
