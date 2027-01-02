import { describe, expect, it } from 'vitest';

import { answerKeys, blockStates, firstShown, liveKey, paced, paceFrom, settled, type Pace, visibleText, wordsKey } from './stream.ts';

describe('the model’s words from the stream to the record (plan-ui-polish 二)', () => {
  it('a turn’s words keep one key while they stream and after they land in the record', () => {
    const before = [{ kind: 'words', who: 'person' }, { kind: 'words', who: 'agent' }, { kind: 'work' }];
    // Streaming: the turn has one answer already, so the live words become its second.
    const live = liveKey(7, before);
    // Landed: the same words, read back from the record.
    const after = [...before, { kind: 'words', who: 'agent' }];
    expect(answerKeys(7, after)[3]).toBe(live);
    // The first answer keeps its own key, and other items have none.
    expect(answerKeys(7, after)).toEqual([undefined, wordsKey(7, 0), undefined, wordsKey(7, 1)]);
    expect(liveKey(8, [])).not.toBe(live);
  });

  /** An answer that arrives so, drawn at 60 frames a second: how much came out with each frame, and how long the rest took once all was there. */
  const drawnAs = (arrivals: readonly (readonly [at: number, units: number])[]): { readonly frames: readonly number[]; readonly rest: number } => {
    const total = arrivals.reduce((sum, [, units]) => sum + units, 0);
    const last = arrivals.at(-1)![0];
    const frames: number[] = [];
    let pace: Pace = paceFrom(0);
    let t = 0;
    for (; pace.out < total && t < 60_000; ) {
      t += 1000 / 60;
      const arrived = arrivals.filter(([at]) => at <= t).reduce((sum, [, units]) => sum + units, 0);
      const before = Math.floor(pace.out);
      pace = paced(pace, { arrived, ended: t >= last }, 1000 / 60, false);
      frames.push(Math.floor(pace.out) - before);
    }
    return { frames, rest: t - last };
  };

  it('words that come in gusts go out at one pace: no stop between two of them, and none at a stroke', () => {
    const { frames, rest } = drawnAs(Array.from({ length: 12 }, (_, n) => [n * 400, 100] as const));
    const settled = frames.slice(90, 260);
    expect(Math.min(...settled)).toBeGreaterThan(0);
    expect(Math.max(...frames)).toBeLessThan(20);
    expect(rest).toBeLessThan(600);
  });

  it('a fast service is kept up with: what is kept back is no more than what comes in a little over a quarter of a second', () => {
    let pace: Pace = paceFrom(0);
    for (let n = 1; n <= 300; n += 1) pace = paced(pace, { arrived: n * 50, ended: false }, 1000 / 60, false);
    expect(300 * 50 - pace.out).toBeLessThan(50 * 60 * 0.3);
  });

  it('after a quiet while, the next frame reveals no more than two frames would, not everything at once', () => {
    const begun = paced(paceFrom(10), { arrived: 10, ended: false }, 16, false);
    const afterIdle = paced(begun, { arrived: 4000, ended: false }, 5000, false).out;
    expect(afterIdle).toBe(paced(begun, { arrived: 4000, ended: false }, 34, false).out);
    expect(afterIdle).toBeLessThan(200);
  });

  it('an answer drawn from its beginning is let out from there; one gone back to while it streams is there at once', () => {
    expect(firstShown(3, true)).toBe(0);
    // The most a fast service sends in what the host gathers for one frame or two.
    expect(firstShown(200, true)).toBe(0);
    expect(firstShown(6000, true)).toBe(6000);
    // A tab gone back to just as an answer, or the next piece of one, has begun.
    expect(firstShown(200, true, false)).toBe(200);
    expect(firstShown(3, false)).toBe(3);
  });

  it('when the system asks for less motion, everything that arrived is shown at once', () => {
    expect(paced(paceFrom(0), { arrived: 4000, ended: false }, 16, true).out).toBe(4000);
  });

  it('a cut never falls inside a character made of two code units', () => {
    const text = 'ok 👍 done';
    const inside = text.indexOf('👍') + 1;
    expect(visibleText(text, inside)).toBe('ok 👍');
    expect(visibleText(text, 2)).toBe('ok');
    expect(visibleText(text, 99)).toBe(text);
  });

  it('while streaming, code in a fence that is still open stays plain; the finished blocks are unchanged as the last grows', () => {
    const early = blockStates('Intro.\n\n```ts\nconst a = 1;', true);
    expect(early.map((block) => block.plain)).toEqual([false, true]);
    const later = blockStates('Intro.\n\n```ts\nconst a = 1;\n```\n\nAfter', true);
    expect(later.map((block) => block.plain)).toEqual([false, false, false]);
    expect(later[0]!.text).toBe(early[0]!.text);
    // Landed: nothing is open any more.
    expect(blockStates('```ts\nconst a = 1;', false).map((block) => block.plain)).toEqual([false]);
  });

  it('a table that is still arriving shows whole rows only, and nothing before it is known to be a table', () => {
    const shown = (text: string, streaming = true): string[] => blockStates(text, streaming).map((block) => block.text);
    expect(shown('Rows:\n\n| a | b')).toEqual(['Rows:']);
    expect(shown('Rows:\n\n| a | b |\n|--')).toEqual(['Rows:']);
    expect(shown('Rows:\n\n| a | b |\n|---|---:|\n| 1 | ')).toEqual(['Rows:', '| a | b |\n|---|---:|']);
    expect(shown('Rows:\n\n| a | b |\n|---|---:|\n| 1 | 2 |\n| 3')).toEqual(['Rows:', '| a | b |\n|---|---:|\n| 1 | 2 |']);
    // Whole once the words are, and never held back when it is not a table.
    expect(shown('Rows:\n\n| a | b |\n|---|---:|\n| 1 | 2 |', false)).toEqual(['Rows:', '| a | b |\n|---|---:|\n| 1 | 2 |']);
    expect(shown('|x| is its size,\nand it is not')).toEqual(['|x| is its size,\nand it is not']);
    // In an item of a list, after a blank line of its block; not in code.
    expect(shown('1. 甲\n\n   | a | b')).toEqual(['1. 甲']);
    expect(shown('1. 甲\n\n   | a | b |\n   |--')).toEqual(['1. 甲']);
    expect(shown('1. 甲\n\n    | a | b |\n    |---|---|\n    | 1 | 2 |\n    | 3')).toEqual(['1. 甲\n\n    | a | b |\n    |---|---|\n    | 1 | 2 |']);
    expect(shown('1. 甲\n\n   | a | b |\n   |---|---|\n   | 1 | 2 |', false)).toEqual(['1. 甲\n\n   | a | b |\n   |---|---|\n   | 1 | 2 |']);
    expect(shown('```\na\n\n| b')).toEqual(['```\na\n\n| b']);
  });

  it('while streaming, code in an item of a list stays plain too until it is closed', () => {
    expect(blockStates('1. 甲\n\n    ```ts\n    const a = 1;', true).map((block) => block.plain)).toEqual([true]);
    expect(blockStates('1. 甲\n\n    ```ts\n    const a = 1;\n    ```', true).map((block) => block.plain)).toEqual([false]);
  });
});

describe('half-written marks', () => {
  it('bold and code are so from their first letter; a link is its words until its address is there', () => {
    expect(settled('- **样')).toBe('- **样**');
    expect(settled('- **样式*')).toBe('- **样式**');
    expect(settled('- **样式**：只改了 `web/ta')).toBe('- **样式**：只改了 `web/ta`');
    expect(settled('先运行 `a ** b` 再')).toBe('先运行 `a ** b` 再');
    expect(settled('见 [说明](https://exam')).toBe('见 说明');
    expect(settled('数量*（单价+税）')).toBe('数量*（单价+税）');
    expect(settled('**注意 ')).toBe('**注意**');
  });

  it('a line that has only begun waits for its words, and the one over it stays what it is', () => {
    for (const begun of ['-', '- ', '- *', '- **', '2', '2.', '##', '>', '---', '==', '```', '```ts', '``']) expect(settled(`先看这里\n${begun}`), begun).toBe('先看这里');
    expect(settled('- ')).toBeUndefined();
    // In code what is there is there; only the fence that closes it is not.
    expect(settled('```ts\nconst a = 1;\n- ')).toBe('```ts\nconst a = 1;\n- ');
    expect(settled('```ts\nconst a = 1;\n``')).toBe('```ts\nconst a = 1;');
  });

  it('a line far in, or with much room in it, is looked at as fast as any other', () => {
    const began = performance.now();
    for (const line of [`${' '.repeat(3000)}x`, `-${' '.repeat(3000)}x`, `${'> '.repeat(1500)}x`, `${'-='.repeat(1500)}x`]) expect(settled(`先看这里\n${line}`)).toBe(`先看这里\n${line}`);
    expect(settled(`先看这里\n${' '.repeat(3000)}- `)).toBe('先看这里');
    expect(performance.now() - began).toBeLessThan(200);
  });

  it('once they are all there, the words are as they were written', () => {
    expect(blockStates('- **样', false)).toEqual([{ text: '- **样', plain: false }]);
  });
});
