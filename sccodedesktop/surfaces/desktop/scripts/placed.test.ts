/** What the build stops on: a bundled source that looks for a file beside itself. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, expect, it } from 'vitest';

const { onlyPlaced, placed } = (await import(new URL('./placed.mjs', import.meta.url).href)) as { placed: (options: object) => Promise<string[]>; onlyPlaced: (options: object, known: readonly string[]) => Promise<void> };

const root = mkdtempSync(join(tmpdir(), 'sccode-placed-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

it('a source that looks beside itself is named, small bundles too; one whose looking nothing uses is not', async () => {
  mkdirSync(join(root, 'lib'));
  const files = {
    'main.ts': "import { used } from './lib/index.ts';\nconsole.log(used, import.meta.url);\n",
    'lib/index.ts': "export { used } from './used.ts';\nexport { idle } from './idle.ts';\nimport './reads.ts';\n",
    'lib/used.ts': '// new URL(\'./x\', import.meta.url) is only spoken of here.\nexport const used = 1;\n',
    'lib/idle.ts': "export const idle = () => new URL('./idle.txt', import.meta.url);\n",
    'lib/reads.ts': "import { readFileSync } from 'node:fs';\nexport const TEXT = readFileSync(new URL('./text.txt', import.meta.url), 'utf8');\n",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  const options = { absWorkingDir: root, entryPoints: ['main.ts'], outfile: 'out.js', bundle: true, platform: 'node', format: 'esm', minify: true };
  expect(await placed(options)).toEqual(['lib/reads.ts', 'main.ts']);
  await expect(onlyPlaced(options, ['main.ts'])).rejects.toThrow('  lib/reads.ts\n');
  await onlyPlaced(options, ['main.ts', 'lib/reads.ts']);
});
