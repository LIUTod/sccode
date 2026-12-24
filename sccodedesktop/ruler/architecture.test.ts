/**
 * The foundation's two rules, held by a test: dependencies point only from what
 * lives shorter to what lives longer, and the ruler reads the record without touching what it judges.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

/** What each part may import of the others. */
const MAY: Readonly<Record<string, readonly string[]>> = {
  home: [],
  ruler: ['home'],
  kernel: ['home'],
  model: ['kernel', 'home'],
  hands: ['kernel', 'home'],
  session: ['hands', 'model', 'kernel', 'ruler', 'home'],
  surfaces: ['session'],
};

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    // What is made up for the desktop's self-test is test data, as the test files are.
    if (name === 'node_modules' || name === 'selftest-seed') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...sources(path));
    else if (/\.(ts|mjs)$/.test(name) && !/\.test\.ts$/.test(name) && !path.includes(`${join('wire', 'test')}`)) found.push(path);
  }
  return found;
}

describe('dependencies point from shorter-lived to longer-lived', () => {
  for (const [part, allowed] of Object.entries(MAY)) {
    it(`${part} imports only ${allowed.length === 0 ? 'nothing of the others' : allowed.join(', ')}`, () => {
      const wrong: string[] = [];
      for (const file of sources(join(root, part))) {
        const text = readFileSync(file, 'utf8');
        for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"](@sccode\/([a-z]+)|(\.\.\/)+([a-z]+)\/)/g)) {
          const target = match[2] ?? match[4];
          // A relative path that climbs out of the part into another one counts too.
          const climbs = match[3] !== undefined && !relative(root, join(file, '..', match[1]!)).startsWith(part);
          if (target === undefined || (match[3] !== undefined && !climbs)) continue;
          const name = target === 'service' || target === 'desktop' ? 'surfaces' : target;
          if (name !== part && !allowed.includes(name)) wrong.push(`${relative(root, file)} imports ${match[1]!}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }
});
