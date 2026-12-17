import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { HelperResponse, KillPlan, KillResult, ScanResult } from '@localwho/shared';
import { Helper } from '../src/handler.ts';
import { probeTls } from '../src/tls-probe.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'localwho-it-')));
const repo = join(base, 'fixture-repo');
const children: ChildProcess[] = [];

const SERVER = `
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
const handler = (req, res) => { console.log('REQUEST ' + req.url); res.end('ok'); };
const server = process.env.TLS
  ? https.createServer({ key: readFileSync('key.pem'), cert: readFileSync('cert.pem') }, handler)
  : http.createServer(handler);
server.listen(0, '127.0.0.1', () => console.log('PORT ' + server.address().port));
`;

// Mimics npm: a node process that runs the script through `sh -c`, which stays alive because
// of the trailing command (no exec optimization).
const RUNNER = `
import { spawn } from 'node:child_process';
spawn('/bin/sh', ['-c', 'node server.mjs; true'], { stdio: 'inherit' });
`;

interface Started {
  child: ChildProcess;
  port: number;
  output: string[];
}

function start(script: string, env: Record<string, string> = {}): Promise<Started> {
  // Own process group, so cleanup can take down grandchildren even when a test fails midway.
  const child = spawn(process.execPath, [script], {
    cwd: repo,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
    detached: true,
  });
  children.push(child);
  const output: string[] = [];
  return new Promise((resolve, reject) => {
    child.stdout?.setEncoding('utf8').on('data', (data: string) => {
      output.push(...data.trim().split('\n'));
      const port = output.map((line) => /^PORT (\d+)$/.exec(line)?.[1]).find(Boolean);
      if (port) resolve({ child, port: Number(port), output });
    });
    child.on('exit', (code) => reject(new Error(`exited early with ${code}`)));
  });
}

function result<T>(response: HelperResponse): T {
  assert.equal(response.error, undefined, JSON.stringify(response.error));
  return response.result as T;
}

before(() => {
  mkdirSync(join(repo, '.git'), { recursive: true });
  writeFileSync(join(repo, '.git/HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(
    join(repo, '.git/config'),
    '[remote "origin"]\n\turl = git@github.com:acme/fixture.git\n',
  );
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: '@acme/fixture-app' }));
  writeFileSync(join(repo, 'server.mjs'), SERVER);
  writeFileSync(join(repo, 'runner.mjs'), RUNNER);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
    ].concat(['-keyout', join(repo, 'key.pem'), '-out', join(repo, 'cert.pem')]),
    { stdio: 'ignore' },
  );
});

after(() => {
  for (const child of children) {
    try {
      process.kill(-(child.pid ?? 0), 'SIGKILL');
    } catch {
      // Group already gone.
    }
  }
  rmSync(base, { recursive: true, force: true });
});

describe('TLS probe', () => {
  it('tells http from https without sending an HTTP request', async () => {
    const plain = await start('server.mjs');
    const secure = await start('server.mjs', { TLS: '1' });
    assert.equal(await probeTls(plain.port, '127.0.0.1'), false);
    assert.equal(await probeTls(secure.port, '127.0.0.1'), true);
    assert.deepEqual(
      [...plain.output, ...secure.output].filter((line) => line.startsWith('REQUEST')),
      [],
    );
    plain.child.kill();
    secure.child.kill();
  });
});

describe('helper against a real dev server', () => {
  it('scans, plans and stops an npm-like process chain', async () => {
    const server = await start('runner.mjs');
    const helper = new Helper();

    const scan = result<ScanResult>(
      await helper.handle({
        id: 1,
        type: 'scan',
        params: { portRanges: [[server.port, server.port]] },
      }),
    );
    assert.equal(scan.ports.length, 1);
    const info = scan.ports[0]!;
    assert.equal(info.repo?.name, 'fixture-repo');
    assert.equal(info.repo?.remote, 'github.com/acme/fixture');
    assert.equal(info.repo?.branch, 'main');
    assert.equal(info.packageName, '@acme/fixture-app');
    assert.equal(info.cwd, repo);
    assert.equal(info.protocol, 'http');
    assert.equal(info.stoppable, true);
    assert.equal(server.output.filter((line) => line.startsWith('REQUEST')).length, 0);

    const plan = result<KillPlan>(
      await helper.handle({ id: 2, type: 'killPlan', params: { port: info.port, pid: info.pid } }),
    );
    assert.equal(plan.processes[0]?.pid, server.child.pid);
    // /bin/sh is bash in POSIX mode on macOS, so ps reports it as bash.
    assert.deepEqual(
      plan.processes.map((p) => p.name.replace(/^bash$/, 'sh')),
      ['node', 'sh', 'node'],
    );
    assert.ok(!plan.processes.some((p) => p.pid === process.pid));

    const killed = result<KillResult>(
      await helper.handle({ id: 3, type: 'kill', params: { planId: plan.planId } }),
    );
    assert.equal(killed.portFree, true);
    assert.equal(killed.forced, false);
    assert.deepEqual(killed.survivingPids, []);
    assert.equal(killed.killedPids.length, 3);
  });

  it('rejects PIDs, plans and folders that do not come from the last scan', async () => {
    const helper = new Helper();
    const server = await start('server.mjs');
    await helper.handle({
      id: 1,
      type: 'scan',
      params: { portRanges: [[server.port, server.port]] },
    });

    const foreignPid = await helper.handle({
      id: 2,
      type: 'killPlan',
      params: { port: server.port, pid: process.pid },
    });
    assert.equal(foreignPid.error?.code, 'NOT_IN_LAST_SCAN');

    const unknownPlan = await helper.handle({ id: 3, type: 'kill', params: { planId: 'nope' } });
    assert.equal(unknownPlan.error?.code, 'PLAN_EXPIRED');

    const folder = await helper.handle({
      id: 4,
      type: 'openFolder',
      params: { path: '/etc', app: 'finder' },
    });
    assert.equal(folder.error?.code, 'NOT_IN_LAST_SCAN');

    const badRanges = await helper.handle({ id: 5, type: 'scan', params: { portRanges: 'all' } });
    assert.equal(badRanges.error?.code, 'BAD_REQUEST');
    server.child.kill();
  });

  it('keeps the scan fast with a warm cache', async () => {
    const helper = new Helper();
    const server = await start('server.mjs');
    const params = { portRanges: [[server.port, server.port]] };
    await helper.handle({ id: 1, type: 'scan', params });
    const warm = result<ScanResult>(await helper.handle({ id: 2, type: 'scan', params }));
    assert.ok(warm.durationMs < 500, `warm scan took ${warm.durationMs} ms`);
    server.child.kill();
  });
});

describe('fixtures', () => {
  it('wrote a readable package.json', () => {
    assert.match(readFileSync(join(repo, 'package.json'), 'utf8'), /fixture-app/);
  });
});
