import { connect } from 'node:tls';

/**
 * Detects HTTPS by attempting a TLS handshake and closing right after it. No HTTP request is
 * sent, so the app (SSR, CMS calls) is never triggered. A plain HTTP server answers the
 * ClientHello with a parse error, which ends up as a socket error here.
 */
export function probeTls(port: number, host: string, timeoutMs = 700): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = connect({ host, port, servername: 'localhost', rejectUnauthorized: false });
    const finish = (isTls: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(isTls);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('secureConnect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('close', () => finish(false));
  });
}
