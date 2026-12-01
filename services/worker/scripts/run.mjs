// Runs a TypeScript script from this package by bundling it first with tsup.
// (@poddn/core ships TS source without "type": "module", so plain tsx can't import its
// named ESM exports; bundling sidesteps that and matches how the worker itself ships.)
import { mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'tsup';

const [entry, ...args] = process.argv.slice(2);
if (!entry) {
  console.error('usage: node scripts/run.mjs <script.ts> [...args]');
  process.exit(2);
}
const outDir = resolve('tmp/scripts');
mkdirSync(outDir, { recursive: true });
await build({
  entry: { [basename(entry).replace(/\.ts$/, '')]: entry },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir,
  outExtension: () => ({ js: '.mjs' }),
  noExternal: ['@poddn/core'],
  external: ['@supabase/supabase-js', 'openai', '@anthropic-ai/sdk'],
  silent: true,
  config: false,
  clean: false,
});
process.argv = [process.argv[0], entry, ...args];
await import(pathToFileURL(join(outDir, basename(entry).replace(/\.ts$/, '.mjs'))).href);
