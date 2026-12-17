import { DEFAULT_PORT_RANGES, parsePortRanges } from '@localwho/shared';
import { Helper } from './handler.ts';
import { MAX_OUTGOING_BYTES, MessageReader, encodeMessage } from './native-messaging.ts';
import { VERSION } from './version.ts';

function runNativeHost(): void {
  // stdout carries the protocol; any stray log line would corrupt it.
  const toStderr = (...args: unknown[]): void => {
    process.stderr.write(`${args.map(String).join(' ')}\n`);
  };
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;

  const helper = new Helper();
  const reader = new MessageReader();
  let pending = 0;
  let inputEnded = false;

  const write = (response: unknown): void => {
    let frame = encodeMessage(response);
    if (frame.length - 4 > MAX_OUTGOING_BYTES) {
      const id = (response as { id?: number }).id ?? -1;
      frame = encodeMessage({
        id,
        error: { code: 'MESSAGE_TOO_LARGE', message: 'Antwort grösser als 1 MB.' },
      });
    }
    process.stdout.write(frame);
  };

  const exitIfDone = (): void => {
    if (inputEnded && pending === 0) process.exit(0);
  };

  process.stdin.on('data', (chunk: Buffer) => {
    let messages: unknown[];
    try {
      messages = reader.push(chunk);
    } catch {
      write({
        id: -1,
        error: { code: 'BAD_REQUEST', message: 'Nachricht ist kein gültiges JSON.' },
      });
      return;
    }
    for (const message of messages) {
      pending++;
      void helper.handle(message).then((response) => {
        write(response);
        pending--;
        exitIfDone();
      });
    }
  });
  // Chrome closes stdin when the port disconnects (side panel closed).
  process.stdin.on('end', () => {
    inputEnded = true;
    exitIfDone();
  });
}

async function runCli(args: string[]): Promise<void> {
  const option = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  if (args.includes('--version')) {
    console.log(VERSION);
    return;
  }

  const rangesArg = option('--ranges');
  const parsed = rangesArg ? parsePortRanges(rangesArg) : null;
  if (parsed?.errors.length) throw new Error(parsed.errors.join('\n'));
  const portRanges = parsed?.ranges ?? DEFAULT_PORT_RANGES;

  const helper = new Helper();
  const scan = await helper.handle({
    id: 1,
    type: 'scan',
    params: { portRanges, probeProtocol: !args.includes('--no-probe') },
  });
  const killPort = option('--kill-plan') ?? option('--kill');
  if (!killPort) {
    console.log(JSON.stringify(scan, null, 2));
    return;
  }

  const target = (
    scan.result as { ports: { port: number; pid: number }[] } | undefined
  )?.ports.find((p) => p.port === Number(killPort));
  if (!target) throw new Error(`Auf Port ${killPort} läuft nichts Überwachtes.`);
  const plan = await helper.handle({ id: 2, type: 'killPlan', params: target });
  console.log(JSON.stringify(plan, null, 2));
  if (args.includes('--kill') && args.includes('--yes') && plan.result) {
    const planId = (plan.result as { planId: string }).planId;
    console.log(
      JSON.stringify(await helper.handle({ id: 3, type: 'kill', params: { planId } }), null, 2),
    );
  }
}

const args = process.argv.slice(2);
const cliFlags = ['--scan', '--kill-plan', '--kill', '--version'];
if (args.some((arg) => cliFlags.includes(arg))) {
  runCli(args).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
} else {
  runNativeHost();
}
