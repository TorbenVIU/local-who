import { execFile } from 'node:child_process';

export interface RunResult {
  stdout: string;
  code: number;
}

/**
 * Runs a binary with an argument array (never through a shell). A non-zero exit code is not an
 * error: lsof and ps exit with 1 when some selected PIDs no longer exist.
 */
export function run(file: string, args: readonly string[], timeoutMs = 5000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        encoding: 'utf8',
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, LC_ALL: 'C' },
      },
      (error, stdout) => {
        if (error && typeof error.code !== 'number') {
          reject(new Error(`${file} failed: ${error.message}`, { cause: error }));
          return;
        }
        resolve({ stdout, code: typeof error?.code === 'number' ? error.code : 0 });
      },
    );
  });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
