import type { Framework } from '@localwho/shared';

const RUNTIMES = new Set(['node', 'bun', 'deno', 'npm', 'npx', 'pnpm', 'yarn', 'tsx']);

function stripExtension(name: string): string {
  return name.replace(/\.(c|m)?js$/, '');
}

/**
 * Extracts identifiers worth matching from a command line: package or bin names after
 * `node_modules/`, bare words and executable basenames. Folder names of the project path are
 * ignored on purpose, so a repo called `next` or `invite-app` does not count as Next.js or Vite.
 */
export function commandIdentifiers(commandLine: string): string[] {
  const ids = new Set<string>();
  for (const rawToken of commandLine.split(/\s+/)) {
    const token = rawToken.replace(/^["']|["']$/g, '');
    if (!token || token.startsWith('-')) continue;

    const modulesIndex = token.lastIndexOf('node_modules/');
    if (modulesIndex >= 0) {
      const rest = token.slice(modulesIndex + 'node_modules/'.length).split('/');
      if (rest[0] === '.bin' && rest[1]) ids.add(stripExtension(rest[1]).toLowerCase());
      else if (rest[0]?.startsWith('@') && rest[1]) ids.add(`${rest[0]}/${rest[1]}`.toLowerCase());
      else if (rest[0]) ids.add(rest[0].toLowerCase());
      continue;
    }

    if (!token.includes('/')) {
      ids.add(token.toLowerCase());
      continue;
    }
    ids.add(stripExtension(token.split('/').at(-1) ?? '').toLowerCase());
  }
  ids.delete('');
  return [...ids];
}

type Matcher = (ids: ReadonlySet<string>) => boolean;

const hasAny =
  (...names: string[]): Matcher =>
  (ids) =>
    names.some((name) => ids.has(name));

const hasPrefix =
  (prefix: string): Matcher =>
  (ids) =>
    [...ids].some((id) => id.startsWith(prefix));

// Storybook first: Storybook projects usually depend on Vite (or Next) as well.
const COMMAND_RULES: [Framework, Matcher][] = [
  [
    'storybook',
    (ids) => hasAny('storybook', 'start-storybook', 'sb')(ids) || hasPrefix('@storybook/')(ids),
  ],
  [
    'spfx',
    hasAny('heft', '@rushstack/heft', 'fast-serve', 'spfx-fast-serve', 'spfx-fast-serve-helpers'),
  ],
  // `next-server` etc. are process titles Next.js sets on its server processes.
  [
    'next',
    hasAny(
      'next',
      'next-server',
      'next-router-worker',
      'next-render-worker-app',
      'next-render-worker-pages',
    ),
  ],
  ['nuxt', hasAny('nuxt', 'nuxi', '@nuxt/cli')],
  ['astro', hasAny('astro')],
  ['vite', hasAny('vite')],
];

const DEPENDENCY_RULES: [Framework, Matcher][] = [
  ['next', hasAny('next')],
  ['nuxt', hasAny('nuxt')],
  ['astro', hasAny('astro')],
  ['storybook', (ids) => ids.has('storybook') || hasPrefix('@storybook/')(ids)],
  ['vite', hasAny('vite')],
];

export interface FrameworkGuess {
  framework: Framework;
  tool: string | null;
}

export function detectFramework(
  commandLine: string,
  dependencies: ReadonlySet<string> | null,
): FrameworkGuess {
  const ids = commandIdentifiers(commandLine);
  const idSet = new Set(ids);

  for (const [framework, matches] of COMMAND_RULES) {
    if (matches(idSet)) return { framework, tool: null };
  }
  // SPFx serves via gulp, heft or fast-serve; any server of an SPFx project is the SPFx one.
  if (dependencies && hasPrefix('@microsoft/sp-')(dependencies)) {
    return { framework: 'spfx', tool: null };
  }

  // A concrete tool on the command line (webpack, craco, jetpack …) beats a guess from the
  // dependencies: a webpack server in a repo that also has Storybook is not Storybook.
  const tool = toolOf(commandLine);
  if (tool) return { framework: 'unknown', tool };

  if (dependencies) {
    for (const [framework, matches] of DEPENDENCY_RULES) {
      if (matches(dependencies)) return { framework, tool: null };
    }
  }
  const fallback = ids.find((id) => !RUNTIMES.has(id) && /^[a-z]/.test(id)) ?? null;
  return { framework: 'unknown', tool: fallback };
}

/** Package or bin name taken from a `node_modules/` path on the command line, unscoped. */
function toolOf(commandLine: string): string | null {
  for (const token of commandLine.split(/\s+/)) {
    const index = token.lastIndexOf('node_modules/');
    if (index < 0) continue;
    const [first, second] = token.slice(index + 'node_modules/'.length).split('/');
    const name = first === '.bin' || first?.startsWith('@') ? second : first;
    if (name && !RUNTIMES.has(name)) return stripExtension(name).toLowerCase();
  }
  return null;
}
