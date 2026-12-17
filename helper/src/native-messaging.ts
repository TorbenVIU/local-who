/** Chrome rejects messages from a native host larger than 1 MB. */
export const MAX_OUTGOING_BYTES = 1024 * 1024;

/** Native messaging framing: 32-bit length in native byte order (little endian on macOS) + UTF-8 JSON. */
export function encodeMessage(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

export class MessageReader {
  private buffer = Buffer.alloc(0);

  /** Feeds a chunk from stdin and returns all messages completed by it. */
  push(chunk: Buffer): unknown[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: unknown[] = [];
    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32LE(0);
      if (this.buffer.length < 4 + length) break;
      const body = this.buffer.subarray(4, 4 + length).toString('utf8');
      this.buffer = this.buffer.subarray(4 + length);
      messages.push(JSON.parse(body));
    }
    return messages;
  }
}
