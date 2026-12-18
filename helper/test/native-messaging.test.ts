import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { describe, it } from 'node:test';
import { PROTOCOL_VERSION } from '@localwho/shared';
import { MessageReader, encodeMessage } from '../src/native-messaging.ts';

describe('framing', () => {
  it('decodes messages split across arbitrary chunks', () => {
    const frames = Buffer.concat([
      encodeMessage({ id: 1, type: 'ping' }),
      encodeMessage({ id: 2, text: 'Grüsse 👋' }),
    ]);
    const reader = new MessageReader();
    const messages: unknown[] = [];
    for (let i = 0; i < frames.length; i += 3) {
      messages.push(...reader.push(frames.subarray(i, i + 3)));
    }
    assert.deepEqual(messages, [
      { id: 1, type: 'ping' },
      { id: 2, text: 'Grüsse 👋' },
    ]);
  });
});

describe('native host process', () => {
  it('answers a ping like Chrome would send it and exits when stdin closes', async () => {
    const host = spawn(process.execPath, [new URL('../src/main.ts', import.meta.url).pathname], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const reader = new MessageReader();
    const response = new Promise<unknown>((resolve) => {
      host.stdout.on('data', (chunk: Buffer) => {
        const [message] = reader.push(chunk);
        if (message) resolve(message);
      });
    });
    const exited = new Promise<number | null>((resolve) => host.on('exit', resolve));

    host.stdin.write(encodeMessage({ id: 7, type: 'ping', params: {} }));
    const message = (await response) as { id: number; result: { protocolVersion: number } };
    assert.equal(message.id, 7);
    assert.equal(message.result.protocolVersion, PROTOCOL_VERSION);

    host.stdin.end();
    assert.equal(await exited, 0);
  });
});
