import { defineConfig } from 'vitest/config';

/**
 * On Windows starting a program takes ten times as long as elsewhere, and a turn of a session starts two dozen (git, for
 * its snapshots and the history): what is over in half a second elsewhere takes several there, and on any computer that
 * is busy with other things. A check that hangs still fails, only later.
 */
const LIMIT_MS = process.platform === 'win32' ? 60_000 : 15_000;

export default defineConfig({
  test: {
    testTimeout: LIMIT_MS,
    hookTimeout: 2 * LIMIT_MS,
    include: ['home/**/*.test.ts', 'ruler/**/*.test.ts', 'kernel/**/*.test.ts', 'model/**/*.test.ts', 'hands/**/*.test.ts', 'session/**/*.test.ts', 'surfaces/**/*.test.ts'],
  },
});
