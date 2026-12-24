/** The person's own backgrounds: kept as copies, read by name only, taken away whole. */

import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { bytesIn, pictures } from './pictures.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const folder = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-图-'));
  made.push(root);
  return join(root, 'backgrounds');
};
const jpeg = (size: number): Uint8Array => new Uint8Array([0xff, 0xd8, ...Array.from({ length: size - 2 }, () => 1)]);

describe('kept pictures', () => {
  it('kept with its small copy, read back by its name, taken away whole', () => {
    const at = folder();
    const kept = pictures(at);
    const id = kept.keep(jpeg(100), jpeg(10))!;
    expect(id).toMatch(/^[a-z0-9-]+$/);
    expect(kept.read(id)).toHaveLength(100);
    expect(kept.read(id, true)).toHaveLength(10);
    expect(bytesIn(at)).toBe(110);
    kept.drop(id);
    expect(kept.read(id)).toBeUndefined();
    expect(readdirSync(at)).toEqual([]);
  });

  it('only pictures are kept, and only by their names is anything read', () => {
    const at = folder();
    const kept = pictures(at);
    expect(kept.keep(new Uint8Array([1, 2, 3, 4, 5]), jpeg(10))).toBeUndefined();
    expect(kept.keep('text', jpeg(10))).toBeUndefined();
    expect(existsSync(at)).toBe(false);
    writeFileSync(join(at, '..', 'secret.jpg'), 'x');
    expect(kept.read('../secret')).toBeUndefined();
    expect(kept.read({ id: 'x' })).toBeUndefined();
    kept.drop('../secret');
    expect(existsSync(join(at, '..', 'secret.jpg'))).toBe(true);
  });
});
