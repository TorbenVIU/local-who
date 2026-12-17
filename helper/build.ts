import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const rootPackage = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: { 'localwho-host': 'src/main.ts', install: 'src/install.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  define: { __LOCALWHO_VERSION__: JSON.stringify(rootPackage.version) },
  logLevel: 'warning',
});
