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
  // @vox/core ships TypeScript source, so it is bundled in; runtime deps stay external.
  noExternal: ['@vox/core'],
  external: ['@supabase/supabase-js', 'openai', '@anthropic-ai/sdk'],
});
