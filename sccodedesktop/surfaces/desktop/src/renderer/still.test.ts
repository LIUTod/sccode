import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

it('what is told again and again is told by the one clock that stops while the window cannot be seen', () => {
  const folder = fileURLToPath(new URL('./', import.meta.url));
  const files = globSync('**/*.{ts,tsx}', { cwd: folder }).filter((name) => !/(?:^|[\\/])selftest|\.test\.tsx?$/.test(name));
  expect(files.length).toBeGreaterThan(50);
  expect(files.filter((name) => readFileSync(`${folder}${name}`, 'utf8').includes('setInterval('))).toEqual(['still.ts']);
});
