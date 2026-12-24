/** The switches of the packed program, read back from its bytes. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

const { wrongFuses } = (await import(new URL('./fuses.mjs', import.meta.url).href)) as { wrongFuses: (folder: string) => string[] };

const root = mkdtempSync(join(tmpdir(), 'sccode-fuses-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
/** A program as large as a real one, its switches (`wire`) somewhere inside. */
const app = (name: string, wire: string | undefined): string => {
  const folder = join(root, name, 'Frameworks');
  mkdirSync(folder, { recursive: true });
  const program = Buffer.alloc(41 * 1024 * 1024);
  if (wire !== undefined) Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, wire.length]), Buffer.from(wire)]).copy(program, 20 * 1024 * 1024);
  writeFileSync(join(folder, 'program'), program);
  writeFileSync(join(folder, 'small'), 'not it');
  return join(root, name);
};

describe('the switches of the packed program', () => {
  it('as they are to be', () => expect(wrongFuses(app('right', '100011011'))).toEqual([]));
  it('as Electron ships them: each one that differs is named', () => {
    expect(wrongFuses(app('shipped', '101100011'))).toEqual(['enableNodeOptionsEnvironmentVariable is on', 'enableNodeCliInspectArguments is on', 'onlyLoadAppFromAsar is off', 'enableEmbeddedAsarIntegrityValidation is off']);
  });
  it('none found is not let through either', () => expect(wrongFuses(app('none', undefined))).toEqual(['no switches found in the program']));
});
