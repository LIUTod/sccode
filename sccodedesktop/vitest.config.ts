import { defineConfig } from 'vitest/config';

import { LIMIT_MS } from './limits.ts';

export default defineConfig({
  test: {
    testTimeout: LIMIT_MS,
    hookTimeout: 2 * LIMIT_MS,
    include: ['home/**/*.test.ts', 'ruler/**/*.test.ts', 'kernel/**/*.test.ts', 'model/**/*.test.ts', 'hands/**/*.test.ts', 'session/**/*.test.ts', 'surfaces/**/*.test.ts'],
  },
});
