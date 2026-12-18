export type PortRange = readonly [start: number, end: number];

export type Framework = 'next' | 'vite' | 'storybook' | 'spfx' | 'astro' | 'nuxt' | 'unknown';

export type Protocol = 'http' | 'https';

export type EditorApp = 'vscode' | 'cursor' | 'webstorm' | 'zed' | 'finder';

export interface RepoInfo {
  root: string;
  /** Folder name of the repo root; remote names are often generic (`frontend`). */
  name: string;
  branch: string | null;
  /** `host/path` of the origin remote, without credentials. */
  remote: string | null;
}

export interface ListenAddress {
  /** Normalized bind address: `0.0.0.0`, `::`, `127.0.0.1` or `::1`. */
  host: string;
  family: 'IPv4' | 'IPv6';
}

export interface PortInfo {
  port: number;
  addresses: ListenAddress[];
  /** True when another process listens on the same port (e.g. one on IPv4, one on IPv6). */
  sharedPort: boolean;
  pid: number;
  ppid: number;
  processName: string;
  commandLine: string;
  /** Epoch milliseconds. */
  startedAt: number;
  cwd: string | null;
  repo: RepoInfo | null;
  packageName: string | null;
  packageDir: string | null;
  framework: Framework;
  /** Best guess for the tool behind an unknown framework, e.g. a bin name. */
  tool: string | null;
  protocol: Protocol;
  stoppable: boolean;
}

export interface PingResult {
  version: string;
  protocolVersion: number;
  node: string;
}

export interface ScanParams {
  portRanges: PortRange[];
  /** Defaults to true. The TLS probe is skipped for one-shot lookups. */
  probeProtocol?: boolean;
}

export interface ScanResult {
  ports: PortInfo[];
  scannedAt: number;
  durationMs: number;
}

export interface KillPlanParams {
  port: number;
  pid: number;
}

export interface PlannedProcess {
  pid: number;
  ppid: number;
  name: string;
  commandLine: string;
  depth: number;
}

export interface KillPlan {
  planId: string;
  port: number;
  processes: PlannedProcess[];
  /** Other monitored ports whose listener would be stopped as well. */
  alsoStopsPorts: number[];
}

export interface KillParams {
  planId: string;
}

export interface KillResult {
  killedPids: number[];
  survivingPids: number[];
  forced: boolean;
  portFree: boolean;
}

export interface OpenFolderParams {
  path: string;
  app: EditorApp;
}

export interface RequestMap {
  ping: { params: Record<string, never>; result: PingResult };
  scan: { params: ScanParams; result: ScanResult };
  killPlan: { params: KillPlanParams; result: KillPlan };
  kill: { params: KillParams; result: KillResult };
  openFolder: { params: OpenFolderParams; result: { openedWith: EditorApp } };
}

export type RequestType = keyof RequestMap;

export type HelperRequest = {
  [K in RequestType]: { id: number; type: K; params: RequestMap[K]['params'] };
}[RequestType];

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNKNOWN_TYPE'
  | 'NOT_IN_LAST_SCAN'
  | 'NOT_STOPPABLE'
  | 'PLAN_EXPIRED'
  | 'UNSUPPORTED_PLATFORM'
  | 'NODE_TOO_OLD'
  | 'MESSAGE_TOO_LARGE'
  | 'INTERNAL';

export interface HelperError {
  code: ErrorCode;
  message: string;
}

export type HelperResponse<T = unknown> =
  { id: number; result: T; error?: never } | { id: number; error: HelperError; result?: never };
