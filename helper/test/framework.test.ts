import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandIdentifiers, detectFramework } from '../src/framework.ts';

const deps = (...names: string[]): Set<string> => new Set(names);

describe('detectFramework', () => {
  const cases: [string, string, Set<string> | null, string, string | null][] = [
    ['Next.js child with process title', 'next-server (v15.5.29)', null, 'next', null],
    [
      'Next.js start-server',
      'node /p/app/node_modules/next/dist/server/lib/start-server.js',
      null,
      'next',
      null,
    ],
    [
      'Next.js via pnpm store',
      'node /p/app/node_modules/.pnpm/next@15.1.0_react@19/node_modules/next/dist/bin/next dev',
      null,
      'next',
      null,
    ],
    ['Vite bin', '/n/bin/node /p/app/node_modules/.bin/vite', deps('vite'), 'vite', null],
    [
      'Storybook wins over Vite',
      'node /p/sg/node_modules/.bin/storybook dev -p 6006',
      deps('vite', '@storybook/react-vite'),
      'storybook',
      null,
    ],
    [
      'Heft (SPFx)',
      'node /p/spfx/node_modules/@rushstack/heft/bin/heft start --clean',
      null,
      'spfx',
      null,
    ],
    ['fast-serve (SPFx)', 'node /p/spfx/node_modules/.bin/fast-serve', null, 'spfx', null],
    [
      'gulp serve in SPFx project',
      'node /p/spfx/node_modules/.bin/gulp serve',
      deps('@microsoft/sp-core-library', 'gulp'),
      'spfx',
      null,
    ],
    ['Astro', 'node /p/site/node_modules/.bin/astro dev', null, 'astro', null],
    [
      'concrete tool beats dependency guess',
      'node /p/sg/node_modules/.bin/jetpack',
      deps('@storybook/react', 'vite'),
      'unknown',
      'jetpack',
    ],
    [
      'scoped tool',
      'node /p/wap/node_modules/@craco/craco/dist/scripts/start.js',
      deps('vite'),
      'unknown',
      'craco',
    ],
    ['generic script falls back to dependencies', 'node server.js', deps('next'), 'next', null],
    ['vitest is not vite', 'node /p/app/node_modules/.bin/vitest --ui', null, 'unknown', 'vitest'],
    [
      'project folder names do not count',
      'node /Users/me/next/invite-app/server.js',
      null,
      'unknown',
      'server',
    ],
  ];

  for (const [name, commandLine, dependencies, framework, tool] of cases) {
    it(name, () => {
      assert.deepEqual(detectFramework(commandLine, dependencies), { framework, tool });
    });
  }
});

describe('commandIdentifiers', () => {
  it('collects package names, bin names and bare words but no project folders', () => {
    assert.deepEqual(
      commandIdentifiers(
        '/Users/me/.nvm/bin/node /Users/me/next/node_modules/.bin/vite --port 5173',
      ),
      ['node', 'vite', '5173'],
    );
  });
});
