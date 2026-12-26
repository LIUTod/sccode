import { describe, expect, it } from 'vitest';

import { answerKeys, blockStates, firstShown, liveKey, nextShown, visibleText, wordsKey } from './stream.ts';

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

  it('after a quiet while, the next frame reveals no more than two frames would, not everything at once', () => {
    const afterIdle = nextShown(0, 4000, 5000, false);
    const afterFrame = nextShown(0, 4000, 34, false);
    expect(afterIdle).toBe(afterFrame);
    expect(afterIdle).toBeLessThan(4000);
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
    expect(nextShown(0, 4000, 16, true)).toBe(4000);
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
