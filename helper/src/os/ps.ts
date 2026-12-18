import { run } from '../exec.ts';

const PS = '/bin/ps';

export interface ProcessEntry {
  pid: number;
  ppid: number;
  pgid: number;
  uid: number;
  /** Epoch milliseconds, second precision. Together with the PID it identifies a process. */
  startedAt: number;
  /** Accounting name (`ucomm`), e.g. `node` even when the process changed its title. */
  name: string;
  /** Full command line as shown by ps, reflecting `process.title` changes. */
  command: string;
}

export type ProcessTable = Map<number, ProcessEntry>;

const MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/** Parses `lstart` like `Thu Dec 17 14:20:10 2026` (local time, LC_ALL=C). */
export function parseLstart(value: string): number | null {
  const match = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const [, month, day, hours, minutes, seconds, year] = match;
  const monthIndex = MONTHS[month ?? ''];
  if (monthIndex === undefined) return null;
  return new Date(
    Number(year),
    monthIndex,
    Number(day),
    Number(hours),
    Number(minutes),
    Number(seconds),
  ).getTime();
}

const DETAIL_LINE =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s?(.*)$/;

/**
 * Merges the output of two ps calls. ucomm and command can both contain spaces, so each one
 * has to be the last column of its own call.
 */
export function parseProcessTable(detailOutput: string, nameOutput: string): ProcessTable {
  const names = new Map<number, string>();
  for (const line of nameOutput.split('\n')) {
    const match = /^\s*(\d+)\s(.*)$/.exec(line);
    if (match) names.set(Number(match[1]), (match[2] ?? '').trim());
  }

  const table: ProcessTable = new Map();
  for (const line of detailOutput.split('\n')) {
    const match = DETAIL_LINE.exec(line);
    if (!match) continue;
    const startedAt = parseLstart(match[5] ?? '');
    if (startedAt === null) continue;
    const pid = Number(match[1]);
    table.set(pid, {
      pid,
      ppid: Number(match[2]),
      pgid: Number(match[3]),
      uid: Number(match[4]),
      startedAt,
      name: names.get(pid) ?? '',
      command: (match[6] ?? '').trim(),
    });
  }
  return table;
}

/** Reads the given PIDs, or all processes when `pids` is omitted. */
export async function readProcesses(pids?: readonly number[]): Promise<ProcessTable> {
  if (pids?.length === 0) return new Map();
  const selection = pids ? ['-p', pids.join(',')] : ['-A'];
  const [details, names] = await Promise.all([
    run(PS, ['-ww', ...selection, '-o', 'pid=,ppid=,pgid=,uid=,lstart=,command=']),
    run(PS, [...selection, '-o', 'pid=,ucomm=']),
  ]);
  return parseProcessTable(details.stdout, names.stdout);
}

/** PIDs that still exist and are not zombies. */
export async function aliveAmong(pids: readonly number[]): Promise<Set<number>> {
  if (pids.length === 0) return new Set();
  const { stdout } = await run(PS, ['-p', pids.join(','), '-o', 'pid=,stat=']);
  const alive = new Set<number>();
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\S+)/.exec(line);
    if (match && !match[2]?.startsWith('Z')) alive.add(Number(match[1]));
  }
  return alive;
}
