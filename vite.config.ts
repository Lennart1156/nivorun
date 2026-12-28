import { defineConfig } from 'vitest/config';

// Relative base keeps every asset path valid on GitHub Pages project subpaths
// (https://<user>.github.io/nivorun/) and on local previews without changes.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1800,
    sourcemap: false,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
