import type { ListenAddress } from '@localwho/shared';
import { run } from '../exec.ts';

const LSOF = '/usr/sbin/lsof';

export interface RawListener extends ListenAddress {
  pid: number;
  command: string;
  port: number;
}

export const LOCAL_BIND_HOSTS: ReadonlySet<string> = new Set(['0.0.0.0', '::', '127.0.0.1', '::1']);

export function parseAddress(
  name: string,
  family: ListenAddress['family'],
): { host: string; port: number } | null {
  const separator = name.lastIndexOf(':');
  if (separator <= 0) return null;
  const port = Number(name.slice(separator + 1));
  if (!Number.isInteger(port) || port <= 0) return null;
  let host = name.slice(0, separator);
  if (host === '*') host = family === 'IPv6' ? '::' : '0.0.0.0';
  host = host.replace(/^\[(.*)\]$/, '$1');
  return { host, port };
}

/** Parses `lsof -F pctn` output (one field per line, prefixed with its tag). */
export function parseListenerOutput(output: string): RawListener[] {
  const listeners: RawListener[] = [];
  let pid = -1;
  let command = '';
  let family: ListenAddress['family'] = 'IPv4';

  for (const line of output.split('\n')) {
    if (!line) continue;
    const value = line.slice(1);
    switch (line[0]) {
      case 'p':
        pid = Number(value);
        command = '';
        break;
      case 'c':
        command = value;
        break;
      case 'f':
        family = 'IPv4';
        break;
      case 't':
        family = value === 'IPv6' ? 'IPv6' : 'IPv4';
        break;
      case 'n': {
        const address = parseAddress(value, family);
        if (address && pid > 0) listeners.push({ pid, command, family, ...address });
        break;
      }
    }
  }
  return listeners;
}

/** Parses `lsof -d cwd -F pn` output into pid → cwd. */
export function parseCwdOutput(output: string): Map<number, string> {
  const cwds = new Map<number, string>();
  let pid = -1;
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid > 0) cwds.set(pid, line.slice(1));
  }
  return cwds;
}

function currentUid(): number {
  return process.getuid?.() ?? -1;
}

/** Listening TCP sockets of the current user. Other users' processes are ignored. */
export async function listListeners(): Promise<RawListener[]> {
  const { stdout } = await run(LSOF, [
    '-nP',
    '-a',
    '-u',
    String(currentUid()),
    '-iTCP',
    '-sTCP:LISTEN',
    '-Fpctn',
  ]);
  return parseListenerOutput(stdout);
}

export async function readCwds(pids: readonly number[]): Promise<Map<number, string>> {
  if (pids.length === 0) return new Map();
  const { stdout } = await run(LSOF, ['-nP', '-a', '-p', pids.join(','), '-d', 'cwd', '-Fpn']);
  return parseCwdOutput(stdout);
}

export async function isPortListening(port: number): Promise<boolean> {
  const { stdout } = await run(LSOF, ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
  return stdout.trim().length > 0;
}
