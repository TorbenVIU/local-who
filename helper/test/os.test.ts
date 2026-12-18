import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseAddress, parseCwdOutput, parseListenerOutput } from '../src/os/lsof.ts';
import { parseLstart, parseProcessTable } from '../src/os/ps.ts';

describe('lsof parsing', () => {
  it('parses listeners with address family per file', () => {
    const output = [
      'p8994',
      'cnode',
      'f28',
      'tIPv4',
      'n*:3002',
      'p88128',
      'cnode',
      'f13',
      'tIPv6',
      'n*:3002',
      'f14',
      'tIPv6',
      'n[::1]:5173',
      'p662',
      'cControlCenter',
      'f10',
      'tIPv4',
      'n127.0.0.1:7000',
      '',
    ].join('\n');

    assert.deepEqual(parseListenerOutput(output), [
      { pid: 8994, command: 'node', family: 'IPv4', host: '0.0.0.0', port: 3002 },
      { pid: 88128, command: 'node', family: 'IPv6', host: '::', port: 3002 },
      { pid: 88128, command: 'node', family: 'IPv6', host: '::1', port: 5173 },
      { pid: 662, command: 'ControlCenter', family: 'IPv4', host: '127.0.0.1', port: 7000 },
    ]);
  });

  it('parses addresses', () => {
    assert.deepEqual(parseAddress('192.168.1.5:3000', 'IPv4'), { host: '192.168.1.5', port: 3000 });
    assert.deepEqual(parseAddress('[fe80::1]:3000', 'IPv6'), { host: 'fe80::1', port: 3000 });
    assert.equal(parseAddress('garbage', 'IPv4'), null);
    assert.equal(parseAddress('*:abc', 'IPv4'), null);
  });

  it('parses cwd output', () => {
    const output = 'p100\nfcwd\nn/Users/me/Projects/app\np200\nfcwd\nn/Users/me/with space\n';
    assert.deepEqual(
      [...parseCwdOutput(output)],
      [
        [100, '/Users/me/Projects/app'],
        [200, '/Users/me/with space'],
      ],
    );
  });
});

describe('ps parsing', () => {
  it('parses lstart in local time, also with single-digit days', () => {
    assert.equal(
      parseLstart('Thu Dec 17 14:20:10 2026'),
      new Date(2026, 11, 17, 14, 20, 10).getTime(),
    );
    assert.equal(
      parseLstart('Tue Dec  1 16:16:41 2026'),
      new Date(2026, 11, 1, 16, 16, 41).getTime(),
    );
    assert.equal(parseLstart('yesterday'), null);
  });

  it('merges detail and name output', () => {
    const details = [
      '44768 16977 44768   501 Fri Dec 11 15:31:42 2026     npm run start   ',
      '44784 44768 44768   501 Fri Dec 11 15:31:42 2026     node /p/app/node_modules/.bin/jetpack',
      '16977  1790 16977   501 Tue Dec  1 16:16:41 2026     -zsh',
    ].join('\n');
    const names = [
      '44768 node            ',
      '44784 node',
      '16977 zsh',
      '  999 Google Chrome He',
    ].join('\n');
    const table = parseProcessTable(details, names);
    assert.equal(table.size, 3);
    assert.deepEqual(table.get(44768), {
      pid: 44768,
      ppid: 16977,
      pgid: 44768,
      uid: 501,
      startedAt: new Date(2026, 11, 11, 15, 31, 42).getTime(),
      name: 'node',
      command: 'npm run start',
    });
    assert.equal(table.get(16977)?.command, '-zsh');
    assert.equal(table.get(16977)?.startedAt, new Date(2026, 11, 1, 16, 16, 41).getTime());
  });
});
