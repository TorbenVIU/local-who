import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTENSION_ID, HOST_NAME, MIN_NODE_MAJOR } from '@localwho/shared';
import { wrapperScript } from './wrapper.ts';

const distDir = dirname(fileURLToPath(import.meta.url));
const hostBundle = join(distDir, 'localwho-host.mjs');
const wrapperPath = join(distDir, 'localwho-host');
const manifestDir = join(
  homedir(),
  'Library/Application Support/Google/Chrome/NativeMessagingHosts',
);
const manifestPath = join(manifestDir, `${HOST_NAME}.json`);

function install(): void {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < MIN_NODE_MAJOR) {
    throw new Error(
      `Node ${MIN_NODE_MAJOR} oder neuer ist nötig (aktiv: ${process.versions.node}).`,
    );
  }
  if (!existsSync(hostBundle)) throw new Error(`${hostBundle} fehlt. Zuerst bauen.`);

  writeFileSync(wrapperPath, wrapperScript(process.execPath, hostBundle));
  chmodSync(wrapperPath, 0o755);

  mkdirSync(manifestDir, { recursive: true });
  const manifest = {
    name: HOST_NAME,
    description: 'localWho helper: lists local dev servers',
    path: wrapperPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`✔ Native Host «${HOST_NAME}» installiert`);
  console.log(`  Manifest: ${manifestPath}`);
  console.log(`  Start-Script: ${wrapperPath}`);
  console.log(`  Node: ${process.execPath} (v${process.versions.node})`);
  console.log(`  Erlaubte Extension-ID: ${EXTENSION_ID}`);
}

function uninstall(): void {
  for (const path of [manifestPath, wrapperPath]) {
    if (existsSync(path)) {
      rmSync(path);
      console.log(`✔ Entfernt: ${path}`);
    }
  }
  console.log(`Native Host «${HOST_NAME}» ist deinstalliert.`);
}

try {
  if (process.platform !== 'darwin') throw new Error('localWho unterstützt nur macOS.');
  const command = process.argv[2];
  if (command === 'install') install();
  else if (command === 'uninstall') uninstall();
  else throw new Error('Verwendung: install.mjs install|uninstall');
} catch (error) {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
