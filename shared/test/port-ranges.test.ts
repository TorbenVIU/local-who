import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PORT_RANGES,
  blockedPortsInRanges,
  formatPortRanges,
  isPortInRanges,
  isValidPortRanges,
  parsePortRanges,
} from '../src/port-ranges.ts';

describe('parsePortRanges', () => {
  it('parses single ports and ranges, sorted and merged', () => {
    const { ranges, errors } = parsePortRanges('5173-5199, 3000-3099 4321\n3050-3120');
    assert.deepEqual(errors, []);
    assert.deepEqual(ranges, [
      [3000, 3120],
      [4321, 4321],
      [5173, 5199],
    ]);
  });

  it('merges adjacent ranges', () => {
    assert.deepEqual(parsePortRanges('3000-3009, 3010').ranges, [[3000, 3010]]);
  });

  it('accepts an en dash', () => {
    assert.deepEqual(parsePortRanges('6006–6010').ranges, [[6006, 6010]]);
  });

  it('reports invalid tokens but keeps valid ones', () => {
    const { ranges, errors } = parsePortRanges('abc, 70000, 3000, 5000-4000, 1-2-3');
    assert.deepEqual(ranges, [[3000, 3000]]);
    assert.equal(errors.length, 4);
  });

  it('requires at least one entry', () => {
    assert.equal(parsePortRanges('  ').errors.length, 1);
  });

  it('round-trips with formatPortRanges', () => {
    const text = formatPortRanges(DEFAULT_PORT_RANGES);
    assert.equal(text, '3000-3099, 4173-4180, 4321, 5173-5199, 6006-6010');
    assert.deepEqual(parsePortRanges(text).ranges, DEFAULT_PORT_RANGES);
  });
});

describe('port range helpers', () => {
  it('checks membership', () => {
    assert.equal(isPortInRanges(3000, DEFAULT_PORT_RANGES), true);
    assert.equal(isPortInRanges(4321, DEFAULT_PORT_RANGES), true);
    assert.equal(isPortInRanges(4322, DEFAULT_PORT_RANGES), false);
  });

  it('finds ports Chrome blocks', () => {
    assert.deepEqual(blockedPortsInRanges([[5990, 6010]]), [6000]);
    assert.deepEqual(blockedPortsInRanges(DEFAULT_PORT_RANGES), []);
    assert.deepEqual(blockedPortsInRanges([[6660, 6670]]), [6665, 6666, 6667, 6668, 6669]);
  });

  it('validates stored ranges', () => {
    assert.equal(isValidPortRanges(DEFAULT_PORT_RANGES), true);
    assert.equal(isValidPortRanges([[3000]]), false);
    assert.equal(isValidPortRanges([[4000, 3000]]), false);
    assert.equal(isValidPortRanges('3000'), false);
  });
});
