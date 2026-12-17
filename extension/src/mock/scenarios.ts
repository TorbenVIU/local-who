import type { Framework, PortInfo } from '@localwho/shared';

export type ScenarioId =
  | 'default'
  | 'few'
  | 'many'
  | 'empty'
  | 'slow'
  | 'not-installed'
  | 'forbidden'
  | 'exited'
  | 'crash'
  | 'incompatible'
  | 'version-mismatch'
  | 'scan-error';

export const SCENARIOS: Record<ScenarioId, string> = {
  default: 'Normal (13 Server)',
  few: 'Wenige (3 Server)',
  many: 'Viele (36 Server)',
  empty: 'Keine Server',
  slow: 'Helper antwortet langsam',
  'not-installed': 'Helper nicht installiert',
  forbidden: 'Falsche Extension-ID',
  exited: 'Helper startet nicht',
  crash: 'Helper stürzt nach 8 s ab',
  incompatible: 'Protokoll inkompatibel',
  'version-mismatch': 'Helper-Version veraltet',
  'scan-error': 'Scan schlägt fehl',
};

export type ScreenshotKind = 'site' | 'app' | 'storybook' | 'docs';

export interface MockServer {
  port: number;
  pid: number;
  repo: string | null;
  packageName?: string;
  packageDir?: string;
  framework: Framework;
  tool?: string;
  branch?: string;
  https?: boolean;
  family?: 'IPv4' | 'IPv6';
  sharedPort?: boolean;
  processName?: string;
  commandLine: string;
  /** Runner shown in the stop dialog, e.g. `npm run dev`. */
  runner?: string;
  /** Servers started by the same runner process stop together. */
  group?: string;
  stoppable?: boolean;
  ageMinutes: number;
  /** Fake screenshot; omitted when the app was never opened. */
  screenshot?: { kind: ScreenshotKind; brand: string; title: string; dark?: boolean };
}

const HOME = '/Users/dev/Projects';

const DEFAULT_SERVERS: MockServer[] = [
  {
    port: 3000,
    pid: 41001,
    repo: 'kundenportal',
    framework: 'next',
    branch: 'feature/login-redesign',
    commandLine: 'node /Users/dev/Projects/kundenportal/node_modules/.bin/next dev',
    runner: 'npm run dev',
    ageMinutes: 190,
    screenshot: { kind: 'site', brand: '#0f62fe', title: 'Kundenportal' },
  },
  {
    port: 6006,
    pid: 41012,
    repo: 'kundenportal',
    packageName: '@kunde/ui',
    packageDir: 'packages/ui',
    framework: 'storybook',
    branch: 'feature/login-redesign',
    commandLine: 'node /Users/dev/Projects/kundenportal/node_modules/.bin/storybook dev -p 6006',
    runner: 'npm run storybook',
    ageMinutes: 185,
    screenshot: { kind: 'storybook', brand: '#ff4785', title: 'Button' },
  },
  {
    port: 3001,
    pid: 42001,
    repo: 'design-system',
    packageName: '@acme/docs',
    packageDir: 'apps/docs',
    framework: 'next',
    branch: 'main',
    commandLine: 'next-server (v15.5.2)',
    runner: 'turbo run dev',
    group: 'design-system',
    ageMinutes: 2 * 1440 + 40,
    screenshot: { kind: 'docs', brand: '#7c3aed', title: 'Design System', dark: true },
  },
  {
    port: 6007,
    pid: 42002,
    repo: 'design-system',
    packageName: '@acme/storybook',
    packageDir: 'apps/storybook',
    framework: 'storybook',
    branch: 'main',
    commandLine: 'node /Users/dev/Projects/design-system/node_modules/.bin/storybook dev -p 6007',
    runner: 'turbo run dev',
    group: 'design-system',
    ageMinutes: 2 * 1440 + 40,
    screenshot: { kind: 'storybook', brand: '#7c3aed', title: 'Card' },
  },
  {
    port: 5173,
    pid: 43001,
    repo: 'shop-frontend',
    framework: 'vite',
    branch: 'develop',
    https: true,
    commandLine: 'node /Users/dev/Projects/shop-frontend/node_modules/.bin/vite --host',
    runner: 'pnpm dev',
    ageMinutes: 45,
    screenshot: { kind: 'app', brand: '#059669', title: 'Warenkorb' },
  },
  {
    port: 5174,
    pid: 43020,
    repo: 'shop-frontend',
    packageName: 'shop-admin',
    packageDir: 'admin',
    framework: 'vite',
    branch: 'develop',
    commandLine: 'node /Users/dev/Projects/shop-frontend/node_modules/.bin/vite',
    runner: 'pnpm --filter shop-admin dev',
    ageMinutes: 12,
    screenshot: { kind: 'app', brand: '#334155', title: 'Bestellungen', dark: true },
  },
  {
    port: 4321,
    pid: 44001,
    repo: 'intranet-webparts',
    framework: 'spfx',
    tool: 'heft',
    branch: 'release/2.4',
    commandLine: 'node /Users/dev/Projects/intranet-webparts/node_modules/.bin/heft start --clean',
    runner: 'npm start',
    ageMinutes: 600,
  },
  {
    port: 3005,
    pid: 45001,
    repo: 'marketing-site',
    framework: 'astro',
    branch: 'content/winter-campaign',
    commandLine: 'node /Users/dev/Projects/marketing-site/node_modules/.bin/astro dev --port 3005',
    runner: 'npm run dev',
    ageMinutes: 30,
    screenshot: { kind: 'site', brand: '#ea580c', title: 'Winteraktion' },
  },
  {
    port: 3010,
    pid: 46001,
    repo: 'api-mock',
    framework: 'unknown',
    tool: 'json-server',
    branch: 'main',
    commandLine: 'node /Users/dev/Projects/api-mock/node_modules/.bin/json-server db.json -p 3010',
    runner: 'npm run mock',
    ageMinutes: 3,
  },
  {
    port: 3002,
    pid: 47001,
    repo: 'legacy-app',
    framework: 'unknown',
    tool: 'craco',
    branch: 'hotfix/date-format',
    family: 'IPv4',
    sharedPort: true,
    commandLine: 'node /Users/dev/Projects/legacy-app/node_modules/.bin/craco start',
    runner: 'yarn start',
    ageMinutes: 75,
  },
  {
    port: 3002,
    pid: 47100,
    repo: 'playground',
    framework: 'vite',
    branch: 'main',
    family: 'IPv6',
    sharedPort: true,
    commandLine: 'node /Users/dev/Projects/playground/node_modules/.bin/vite --port 3002',
    runner: 'npm run dev',
    ageMinutes: 1,
  },
  {
    port: 3020,
    pid: 48001,
    repo: 'events-app',
    framework: 'nuxt',
    branch: 'main',
    commandLine: 'node /Users/dev/Projects/events-app/node_modules/.bin/nuxi dev --port 3020',
    runner: 'npm run dev',
    ageMinutes: 4000,
    screenshot: { kind: 'site', brand: '#00a86b', title: 'Events 2027' },
  },
  {
    port: 3050,
    pid: 812,
    repo: null,
    framework: 'unknown',
    processName: 'com.docker.backend',
    commandLine: '/Applications/Docker.app/Contents/MacOS/com.docker.backend',
    stoppable: false,
    ageMinutes: 9000,
  },
];

const MANY_NAMES = [
  'atlas',
  'beacon',
  'cobalt',
  'delta',
  'ember',
  'fjord',
  'granite',
  'harbor',
  'iris',
  'juniper',
  'kestrel',
  'lumen',
  'meridian',
  'nimbus',
  'onyx',
  'pioneer',
  'quartz',
  'ridge',
  'summit',
  'tundra',
  'umbra',
  'vertex',
  'willow',
];

const MANY_FRAMEWORKS: Framework[] = ['next', 'vite', 'storybook', 'astro', 'nuxt'];
const BRANDS = ['#0f62fe', '#ff4785', '#059669', '#ea580c', '#7c3aed', '#0891b2', '#be123c'];

function manyServers(): MockServer[] {
  const generated = Array.from({ length: 36 - DEFAULT_SERVERS.length }, (_, index) => {
    const framework = MANY_FRAMEWORKS[index % MANY_FRAMEWORKS.length] ?? 'vite';
    const name = `${MANY_NAMES[index % MANY_NAMES.length] ?? 'app'}-web`;
    const brand = BRANDS[index % BRANDS.length] ?? '#0f62fe';
    return {
      port: 3060 + index,
      pid: 50000 + index,
      repo: name,
      framework,
      branch: index % 3 === 0 ? 'main' : `feature/task-${100 + index}`,
      commandLine: `node ${HOME}/${name}/node_modules/.bin/${framework} dev`,
      runner: 'npm run dev',
      ageMinutes: 5 + index * 37,
      screenshot:
        index % 4 === 3
          ? undefined
          : {
              kind: framework === 'storybook' ? 'storybook' : index % 2 ? 'app' : 'site',
              brand,
              title: name,
              dark: index % 5 === 0,
            },
    } satisfies MockServer;
  });
  return [...DEFAULT_SERVERS, ...generated];
}

export function serversFor(scenario: ScenarioId): MockServer[] {
  switch (scenario) {
    case 'empty':
    case 'not-installed':
    case 'forbidden':
    case 'exited':
    case 'incompatible':
      return [];
    case 'few':
      return DEFAULT_SERVERS.slice(0, 3);
    case 'many':
      return manyServers();
    default:
      return [...DEFAULT_SERVERS];
  }
}

export function repoRoot(server: MockServer): string | null {
  return server.repo ? `${HOME}/${server.repo}` : null;
}

export function toPortInfo(server: MockServer, startedAt: number): PortInfo {
  const root = repoRoot(server);
  const family = server.family ?? 'IPv4';
  return {
    port: server.port,
    addresses: [{ host: family === 'IPv4' ? '127.0.0.1' : '::1', family }],
    sharedPort: server.sharedPort ?? false,
    pid: server.pid,
    ppid: server.pid - 1,
    processName: server.processName ?? 'node',
    commandLine: server.commandLine,
    startedAt,
    cwd: root && server.packageDir ? `${root}/${server.packageDir}` : root,
    repo:
      root && server.repo
        ? {
            root,
            name: server.repo,
            branch: server.branch ?? null,
            remote: `github.com/acme/${server.repo}`,
          }
        : null,
    packageName: server.packageName ?? server.repo,
    packageDir: root && server.packageDir ? `${root}/${server.packageDir}` : root,
    framework: server.framework,
    tool: server.tool ?? null,
    protocol: server.https ? 'https' : 'http',
    stoppable: server.stoppable ?? true,
  };
}
