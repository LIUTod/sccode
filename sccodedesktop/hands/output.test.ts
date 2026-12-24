/** What a running program prints: kept in a file when long, up to a size; past it, cut, and said so. */

import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { hashOf, Keeping } from './keep.ts';
import { firstOf, KEEP_HEAD, KEEP_TAIL, lastOf, Output } from './output.ts';

/** Half of a character that takes two places. */
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-output-'));
  made.push(dir);
  return join(dir, 'files');
};

describe('keeping in pieces, up to a size', () => {
  it('stops at the limit, on a character boundary, and says it was cut', async () => {
    const dir = folder();
    // 3 bytes a character, so a limit of 1000 bytes falls inside one.
    const keeping = new Keeping(dir, '.txt', 'c1.1', 1000);
    for (let i = 0; i < 100; i += 1) keeping.write('漢'.repeat(100));
    expect(keeping.cut).toBe(true);
    const kept = await keeping.end();
    const bytes = readFileSync(kept.absolute);
    expect(bytes.length).toBe(999);
    expect(bytes.toString('utf8')).toBe('漢'.repeat(333));
    expect(kept.path).toBe(`files/${hashOf('漢'.repeat(333))}.txt`);
    expect(readdirSync(dir)).toEqual([`${hashOf('漢'.repeat(333))}.txt`]);
  });

  it('under the limit, nothing is cut', async () => {
    const keeping = new Keeping(folder(), '.txt', 'c1.1', 1000);
    keeping.write('a'.repeat(1000));
    expect(keeping.cut).toBe(false);
    expect(statSync((await keeping.end()).absolute).size).toBe(1000);
  });
});

describe('output past what one call keeps', () => {
  it('the file holds the first part; the start and the true end come back; the result says where it was cut and where the kept part is', async () => {
    const dir = folder();
    const live: string[] = [];
    const output = new Output(dir, 'c2.1', (text) => live.push(text), 100_000);
    const piece = 'y'.repeat(10_000);
    output.take('START');
    for (let i = 0; i < 100; i += 1) output.take(piece);
    output.take('END');
    const { body, kept } = await output.end();
    expect(kept).toBeDefined();
    expect(statSync(kept!.absolute).size).toBe(100_000);
    expect(readFileSync(kept!.absolute, 'utf8')).toBe(`START${'y'.repeat(100_000 - 5)}`);
    expect(body.startsWith('START')).toBe(true);
    expect(body.endsWith('END')).toBe(true);
    const between = 5 + 1_000_000 + 3 - KEEP_HEAD - KEEP_TAIL;
    expect(body).toContain(`[… ${String(between)} characters in between; the output was cut at 100000 bytes: the part before the cut is kept in ${kept!.absolute}; the rest, apart from the end below, was not kept …]`);
    // What is shown live is not cut: it is the person's view of the command.
    expect(live.join('').length).toBe(1_000_008);
  });

  it('the size is said in MiB when it is a whole number of them', async () => {
    const output = new Output(folder(), 'c2.2', () => {}, 1024 * 1024);
    for (let i = 0; i < 3; i += 1) output.take('z'.repeat(1024 * 1024));
    expect((await output.end()).body).toMatch(/the output was cut at 1 MiB: the part before the cut is kept in .*\.txt; the rest, apart from the end below, was not kept …\]/);
  });
});

describe('the first or the last of a text', () => {
  it('never ends or begins inside a character', () => {
    const text = 'a🎈b🎈';
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((most) => firstOf(text, most))).toEqual(['', 'a', 'a', 'a🎈', 'a🎈b', 'a🎈b', 'a🎈b🎈', 'a🎈b🎈']);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((most) => lastOf(text, most))).toEqual(['', '', '🎈', 'b🎈', 'b🎈', '🎈b🎈', 'a🎈b🎈', 'a🎈b🎈']);
  });

  it('so a long output comes back with whole characters where it was cut, and says how much is between', async () => {
    for (const before of ['', 'x']) {
      const output = new Output(folder(), 'c1.1', () => {});
      const whole = `${before}${'🎈'.repeat(20_000)}`;
      for (let at = 0; at < whole.length; at += 1001) output.take(whole.slice(at, at + 1001));
      const { body } = await output.end();
      expect(body).not.toMatch(HALF);
      const [head, between, tail] = [body.split('\n')[0]!, Number(/(\d+) characters in between/.exec(body)?.[1]), body.split('\n').at(-1)!];
      expect(head.length + between + tail.length).toBe(whole.length);
    }
  });
});
