import {
  HOST_NAME,
  type ErrorCode,
  type HelperResponse,
  type RequestMap,
  type RequestType,
} from '@localwho/shared';

export type ConnectionFailure = 'not-installed' | 'forbidden' | 'exited' | 'protocol' | 'unknown';

/** Maps Chrome's (English, fixed) native messaging error strings to something actionable. */
export function classifyDisconnect(message: string | undefined): ConnectionFailure {
  if (!message) return 'unknown';
  if (message.includes('not found')) return 'not-installed';
  if (message.includes('forbidden')) return 'forbidden';
  if (message.includes('has exited')) return 'exited';
  if (message.includes('communicating')) return 'protocol';
  return 'unknown';
}

export class HelperRequestError extends Error {
  readonly code: ErrorCode | 'TIMEOUT' | 'DISCONNECTED';

  constructor(code: HelperRequestError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Long-lived connection to the native helper. It lives in the side panel page: when the panel
 * closes, the port closes and Chrome ends the helper process.
 */
export class HelperConnection {
  private readonly port: chrome.runtime.Port;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private closed = false;

  constructor(onDisconnect: (failure: ConnectionFailure, message: string) => void) {
    this.port = chrome.runtime.connectNative(HOST_NAME);
    this.port.onMessage.addListener((message: HelperResponse) => this.settle(message));
    this.port.onDisconnect.addListener(() => {
      const message = chrome.runtime.lastError?.message ?? 'Verbindung zum Helper getrennt.';
      this.closed = true;
      this.rejectAll(new HelperRequestError('DISCONNECTED', message));
      onDisconnect(classifyDisconnect(message), message);
    });
  }

  request<K extends RequestType>(
    type: K,
    params: RequestMap[K]['params'],
    timeoutMs = 15_000,
  ): Promise<RequestMap[K]['result']> {
    if (this.closed) {
      return Promise.reject(new HelperRequestError('DISCONNECTED', 'Helper ist nicht verbunden.'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HelperRequestError('TIMEOUT', 'Der Helper antwortet nicht.'));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      this.port.postMessage({ id, type, params });
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.rejectAll(new HelperRequestError('DISCONNECTED', 'Verbindung geschlossen.'));
    this.port.disconnect();
  }

  private settle(message: HelperResponse): void {
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(new HelperRequestError(message.error.code, message.error.message));
    } else {
      pending.resolve(message.result);
    }
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

/** One-shot request: Chrome starts a helper process just for this message. */
export async function sendOneShot<K extends RequestType>(
  type: K,
  params: RequestMap[K]['params'],
): Promise<RequestMap[K]['result']> {
  const response = (await chrome.runtime.sendNativeMessage(HOST_NAME, {
    id: 1,
    type,
    params,
  })) as HelperResponse<RequestMap[K]['result']>;
  if (response.error) throw new HelperRequestError(response.error.code, response.error.message);
  return response.result;
}
