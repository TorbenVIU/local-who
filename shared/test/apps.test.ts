import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  appKeyOf,
  appUrl,
  distinctPackageName,
  formatRunningSince,
  monitoredPortOfUrl,
  sortPorts,
} from '../src/apps.ts';
import { EXTENSION_ID, EXTENSION_PUBLIC_KEY } from '../src/constants.ts';
import { DEFAULT_PORT_RANGES } from '../src/port-ranges.ts';
import type { PortInfo } from '../src/protocol.ts';

function portInfo(overrides: Partial<PortInfo>): PortInfo {
  return {
    port: 3000,
    addresses: [{ host: '::1', family: 'IPv6' }],
    sharedPort: false,
    pid: 100,
    ppid: 1,
    processName: 'node',
    commandLine: 'node',
    startedAt: 0,
    cwd: null,
    repo: null,
    packageName: null,
    packageDir: null,
    framework: 'unknown',
    tool: null,
    protocol: 'http',
    stoppable: true,
    ...overrides,
  };
}

describe('appKeyOf', () => {
  const mono = { root: '/p/mono', name: 'mono', branch: 'main', remote: null };

  it('combines repo root, package name and service', () => {
    const key = appKeyOf({
      repo: mono,
      packageName: '@acme/web',
      packageDir: '/p/mono/apps/web',
      framework: 'next',
      tool: null,
    });
    assert.equal(key, '/p/mono::@acme/web::next');
  });

  it('falls back to the package directory when the package has no name', () => {
    const key = appKeyOf({
      repo: mono,
      packageName: null,
      packageDir: '/p/mono/apps/web',
      framework: 'vite',
      tool: null,
    });
    assert.equal(key, '/p/mono::apps/web::vite');
  });

  it('separates dev servers of one package, e.g. Storybook next to the app', () => {
    const base = { repo: mono, packageName: '@acme/core', packageDir: '/p/mono' } as const;
    const storybook = appKeyOf({ ...base, framework: 'storybook', tool: null });
    const app = appKeyOf({ ...base, framework: 'unknown', tool: 'jetpack' });
    assert.notEqual(storybook, app);
    assert.equal(app, '/p/mono::@acme/core::jetpack');
  });

  it('is null without repo', () => {
    assert.equal(
      appKeyOf({ repo: null, packageName: 'x', packageDir: '/x', framework: 'vite', tool: null }),
      null,
    );
  });
});

describe('distinctPackageName', () => {
  const repo = { root: '/p/viu-ch', name: 'viu-ch', branch: 'main', remote: null };

  it('hides a package name equal to the repo name, ignoring scope and case', () => {
    assert.equal(distinctPackageName({ repo, packageName: '@viu/Viu-CH' }), null);
  });

  it('shows a different package name', () => {
    assert.equal(distinctPackageName({ repo, packageName: '@viu/web' }), '@viu/web');
  });
});

describe('sortPorts', () => {
  it('orders by port, then by pid', () => {
    const repoA = { root: '/a', name: 'a', branch: null, remote: null };
    const repoB = { root: '/b', name: 'b', branch: null, remote: null };
    const sorted = sortPorts([
      portInfo({ port: 6006, repo: repoA, pid: 1 }),
      portInfo({ port: 3001, repo: repoB, pid: 2 }),
      portInfo({ port: 3000, repo: repoA, pid: 3 }),
      portInfo({ port: 5173, repo: null, pid: 4 }),
      portInfo({ port: 3001, repo: repoA, pid: 1 }),
    ]);
    assert.deepEqual(
      sorted.map((p) => [p.port, p.pid]),
      [
        [3000, 3],
        [3001, 1],
        [3001, 2],
        [5173, 4],
        [6006, 1],
      ],
    );
  });
});

describe('formatRunningSince', () => {
  const now = 1_000_000_000;
  it('formats durations', () => {
    assert.equal(formatRunningSince(now - 20_000, now), 'gerade gestartet');
    assert.equal(formatRunningSince(now - 5 * 60_000, now), 'seit 5 Min.');
    assert.equal(formatRunningSince(now - 3 * 3_600_000, now), 'seit 3 Std.');
    assert.equal(formatRunningSince(now - 24 * 3_600_000, now), 'seit 1 Tag');
    assert.equal(formatRunningSince(now - 72 * 3_600_000, now), 'seit 3 Tagen');
  });
});

describe('monitoredPortOfUrl', () => {
  it('accepts localhost variants inside the ranges', () => {
    assert.equal(monitoredPortOfUrl('http://localhost:3000/foo', DEFAULT_PORT_RANGES), 3000);
    assert.equal(monitoredPortOfUrl('https://127.0.0.1:4321/', DEFAULT_PORT_RANGES), 4321);
    assert.equal(monitoredPortOfUrl('http://[::1]:5173/', DEFAULT_PORT_RANGES), 5173);
  });

  it('rejects other hosts, ports and schemes', () => {
    assert.equal(monitoredPortOfUrl('http://example.com:3000/', DEFAULT_PORT_RANGES), null);
    assert.equal(monitoredPortOfUrl('http://localhost:8080/', DEFAULT_PORT_RANGES), null);
    assert.equal(monitoredPortOfUrl('http://localhost/', DEFAULT_PORT_RANGES), null);
    assert.equal(monitoredPortOfUrl('chrome://newtab', DEFAULT_PORT_RANGES), null);
    assert.equal(monitoredPortOfUrl(undefined, DEFAULT_PORT_RANGES), null);
  });
});

describe('appUrl', () => {
  it('uses localhost and the detected protocol', () => {
    assert.equal(appUrl({ port: 4321, protocol: 'https' }), 'https://localhost:4321/');
  });
});

describe('extension identity', () => {
  it('derives the pinned extension ID from the public key', () => {
    const hex = createHash('sha256')
      .update(Buffer.from(EXTENSION_PUBLIC_KEY, 'base64'))
      .digest('hex')
      .slice(0, 32);
    const id = [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
    assert.equal(id, EXTENSION_ID);
  });
});
