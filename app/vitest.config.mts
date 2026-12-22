import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Module snapshots otherwise accumulate across source and config edits.
    fsModuleCache: false,
    cache: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
