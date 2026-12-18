import {
  PROTOCOL_VERSION,
  appKeyOf,
  type PingResult,
  type RequestMap,
  type RequestType,
  type ScanResult,
} from '@localwho/shared';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  HelperConnection,
  HelperRequestError,
  type ConnectionFailure,
} from '../../lib/native-client.ts';
import { touchPreviews } from '../../lib/previews-db.ts';
import { writeScanCache } from '../../lib/scan-cache.ts';
import type { Settings } from '../../lib/settings.ts';

export type HelperFailure = ConnectionFailure | 'timeout' | 'incompatible';

export type HelperStatus =
  | { kind: 'connecting' }
  | { kind: 'ready'; ping: PingResult }
  | { kind: 'failed'; failure: HelperFailure; message: string; ping?: PingResult };

export interface HelperApi {
  status: HelperStatus;
  scan: ScanResult | null;
  scanError: string | null;
  scanning: boolean;
  retry: () => void;
  refresh: () => void;
  request: <K extends RequestType>(
    type: K,
    params: RequestMap[K]['params'],
  ) => Promise<RequestMap[K]['result']>;
}

const TOUCH_INTERVAL_MS = 10 * 60_000;

/** Limits "last seen" writes to one per app every few minutes instead of every poll. */
function dueForTouch(keys: (string | null)[], touchedAt: Map<string, number>): string[] {
  const now = Date.now();
  const due = keys.filter(
    (key): key is string => key !== null && now - (touchedAt.get(key) ?? 0) > TOUCH_INTERVAL_MS,
  );
  for (const key of due) touchedAt.set(key, now);
  return due;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useHelper(settings: Settings | null): HelperApi {
  const [status, setStatus] = useState<HelperStatus>({ kind: 'connecting' });
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [refreshToken, setRefreshToken] = useState(0);
  const connectionRef = useRef<HelperConnection | null>(null);
  const wasReady = useRef(false);
  const autoRetried = useRef(false);
  const touchedAt = useRef(new Map<string, number>());

  useEffect(() => {
    let disposed = false;
    setStatus({ kind: 'connecting' });

    const connection = new HelperConnection((failure, message) => {
      if (disposed) return;
      connectionRef.current = null;
      setStatus({ kind: 'failed', failure, message });
      // A crash mid-session (e.g. after a rebuild) gets one silent reconnect.
      if (wasReady.current && !autoRetried.current) {
        autoRetried.current = true;
        setTimeout(() => setAttempt((n) => n + 1), 1500);
      }
    });
    connectionRef.current = connection;

    connection.request('ping', {}, 10_000).then(
      (ping) => {
        if (disposed) return;
        if (ping.protocolVersion !== PROTOCOL_VERSION) {
          setStatus({
            kind: 'failed',
            failure: 'incompatible',
            message: `Helper spricht Protokoll ${ping.protocolVersion}, die Extension ${PROTOCOL_VERSION}.`,
            ping,
          });
          connection.close();
          return;
        }
        wasReady.current = true;
        setStatus({ kind: 'ready', ping });
      },
      (error: unknown) => {
        if (disposed) return;
        // A disconnect is reported through the onDisconnect callback above.
        if (error instanceof HelperRequestError && error.code === 'DISCONNECTED') return;
        setStatus({ kind: 'failed', failure: 'timeout', message: errorMessage(error) });
        connection.close();
      },
    );

    return () => {
      disposed = true;
      connection.close();
      connectionRef.current = null;
    };
  }, [attempt]);

  const ready = status.kind === 'ready';
  const rangesKey = JSON.stringify(settings?.portRanges ?? null);
  const pollIntervalSec = settings?.pollIntervalSec;

  useEffect(() => {
    const connection = connectionRef.current;
    if (!ready || !connection || !settings) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async (): Promise<void> => {
      // Panel in a minimized window: no need to keep the helper busy.
      if (document.hidden) {
        timer = setTimeout(() => void tick(), 1000);
        return;
      }
      setScanning(true);
      try {
        const result = await connection.request('scan', { portRanges: settings.portRanges });
        if (cancelled) return;
        setScan(result);
        setScanError(null);
        void writeScanCache(result.ports);
        void touchPreviews(dueForTouch(result.ports.map(appKeyOf), touchedAt.current));
      } catch (error) {
        if (cancelled) return;
        if (!(error instanceof HelperRequestError && error.code === 'DISCONNECTED')) {
          setScanError(errorMessage(error));
        }
      } finally {
        if (!cancelled) {
          setScanning(false);
          timer = setTimeout(() => void tick(), settings.pollIntervalSec * 1000);
        }
      }
    };
    void tick();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // settings is covered by rangesKey and pollIntervalSec.
  }, [ready, attempt, rangesKey, pollIntervalSec, refreshToken]);

  const request = useCallback(
    <K extends RequestType>(type: K, params: RequestMap[K]['params']) =>
      connectionRef.current
        ? connectionRef.current.request(type, params)
        : Promise.reject(new HelperRequestError('DISCONNECTED', 'Helper ist nicht verbunden.')),
    [],
  );

  return {
    status,
    scan,
    scanError,
    scanning,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    refresh: useCallback(() => setRefreshToken((n) => n + 1), []),
    request,
  };
}
