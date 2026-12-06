import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  // @poddn/core ships TypeScript source, so it is bundled in; runtime deps stay external.
  noExternal: ['@poddn/core'],
  external: ['@supabase/supabase-js', 'openai', '@sentry/node', 'satori', '@resvg/resvg-js'],
});
