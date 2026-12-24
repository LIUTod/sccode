/** A file put in the place of another: at once, and on Windows once whoever has it open lets go. */

import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { removeHeld, renameOver, renameOverSoon } from './over.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** Two files, and a system that refuses the first `times` tries with `code`, as Windows does while one of them is open. */
function held(times: number, code: string) {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-over-'));
  made.push(dir);
  const [from, to] = [join(dir, 'new'), join(dir, 'kept')];
  writeFileSync(from, 'new');
  writeFileSync(to, 'old');
  let tried = 0;
  const rename = (a: string, b: string): void => {
    tried += 1;
    if (tried <= times) throw Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
    renameSync(a, b);
  };
  return { from, to, rename, tried: () => tried, read: () => readFileSync(to, 'utf8') };
}

describe.each([
  ['renameOver', async (...all: Parameters<typeof renameOver>) => renameOver(...all)],
  ['renameOverSoon', renameOverSoon],
])('%s', (_name, over) => {
  it.each(['EPERM', 'EACCES', 'EBUSY'])('Windows: open in another program for a moment (%s), it is put there after it', async (code) => {
    const { from, to, rename, tried, read } = held(3, code);
    await over(from, to, { platform: 'win32', rename });
    expect(tried()).toBe(4);
    expect(read()).toBe('new');
  });

  it('Windows: open for good, it is said, and the old one is as it was', async () => {
    const { from, to, rename, tried, read } = held(Infinity, 'EPERM');
    await expect(over(from, to, { platform: 'win32', rename })).rejects.toThrow('EPERM');
    expect(tried()).toBe(7);
    expect(read()).toBe('old');
  });

  it('what no waiting helps, and any refusal of another system, is said at once', async () => {
    for (const [platform, code] of [['win32', 'ENOSPC'], ['darwin', 'EPERM'], ['linux', 'EACCES']] as const) {
      const { from, to, rename, tried } = held(1, code);
      await expect(over(from, to, { platform, rename })).rejects.toThrow(code);
      expect(tried()).toBe(1);
    }
  });
});

it('a file taken away: on Windows once whoever has it open lets go, elsewhere at once or not at all', () => {
  for (const [platform, times, ends] of [['win32', 3, 4], ['win32', Infinity, 7], ['linux', 1, 1]] as const) {
    let tried = 0;
    const remove = (): void => {
      tried += 1;
      if (tried <= times) throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
    };
    const taken = (): void => removeHeld('kept', { platform, remove });
    if (ends > times) taken();
    else expect(taken).toThrow('EBUSY');
    expect(tried).toBe(ends);
  }
});
