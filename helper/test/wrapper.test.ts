import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { wrapperScript } from '../src/wrapper.ts';

const home = mkdtempSync(join(tmpdir(), 'localwho-home-'));
after(() => rmSync(home, { recursive: true, force: true }));

function fakeNode(version: string): string {
  const dir = join(home, '.nvm/versions/node', version, 'bin');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'node');
  writeFileSync(path, `#!/bin/sh\necho "${version} $@"\n`);
  chmodSync(path, 0o755);
  return path;
}

function runWrapper(nodePath: string, bundlePath: string): string {
  const wrapper = join(home, 'localwho-host');
  writeFileSync(wrapper, wrapperScript(nodePath, bundlePath));
  chmodSync(wrapper, 0o755);
  return execFileSync(wrapper, ['chrome-extension://abc/'], {
    env: { HOME: home, PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
  }).trim();
}

describe('host start script', () => {
  const v9 = fakeNode('v9.11.2');
  fakeNode('v24.2.0');
  fakeNode('v22.18.0');

  it('uses the pinned node and passes Chrome arguments through', () => {
    assert.equal(runWrapper(v9, '/x/host.mjs'), 'v9.11.2 /x/host.mjs chrome-extension://abc/');
  });

  it('falls back to the newest nvm version when the pinned node is gone', () => {
    assert.equal(
      runWrapper('/gone/node', '/x/host.mjs'),
      'v24.2.0 /x/host.mjs chrome-extension://abc/',
    );
  });

  it('quotes paths with spaces and quotes', () => {
    assert.equal(
      runWrapper(v9, "/Users/me/My Projects/it's/host.mjs"),
      "v9.11.2 /Users/me/My Projects/it's/host.mjs chrome-extension://abc/",
    );
  });
});
