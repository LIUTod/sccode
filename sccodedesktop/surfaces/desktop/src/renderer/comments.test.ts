/** Comments on lines, as the words the person sends, and read back from them. */

import { afterEach, describe, expect, it } from 'vitest';

import { addComments, readComments, type Comment } from './comments.ts';
import { setPrefs } from './prefs.ts';

const one: Comment = { path: 'src/auth/session.ts', side: 'new', from: 20, to: 22, code: 'const ms = 1;\nawait x(ms);\nreturn;', words: '重试前先等 200 毫秒。\n次数写进配置。' };
const two: Comment = { path: 'docs/超时 说明.md', side: 'old', from: 3, to: 3, code: '```js\nx\n```', words: 'Keep this line.' };

describe('comments as words', () => {
  afterEach(() => setPrefs({ language: 'zh' }));

  it('each with its file, its lines and the code it is about, after what the person typed', () => {
    expect(addComments('先改这些', [one, two])).toBe(
      [
        '先改这些',
        '',
        '对改动的意见（2 条）：',
        '',
        '1. `src/auth/session.ts:20-22`',
        '```ts',
        'const ms = 1;',
        'await x(ms);',
        'return;',
        '```',
        '重试前先等 200 毫秒。',
        '次数写进配置。',
        '',
        '2. `docs/超时 说明.md:3`（修改前）',
        '````md',
        '```js',
        'x',
        '```',
        '````',
        'Keep this line.',
      ].join('\n'),
    );
  });

  it('read back as they were, in either language, with the typed words apart', () => {
    for (const language of ['zh', 'en'] as const) {
      setPrefs({ language });
      expect(readComments(addComments('Typed.\n\nMore.', [one, two]))).toEqual({ typed: 'Typed.\n\nMore.', comments: [one, two] });
      expect(readComments(addComments('', [one]))).toEqual({ typed: '', comments: [one] });
    }
  });

  it('other words are not taken for comments', () => {
    expect(readComments('对改动的意见（2 条）：都不错')).toBeUndefined();
    expect(readComments('1. `a.ts:3`\n```\nx\n```\nfine')).toBeUndefined();
    expect(readComments('')).toBeUndefined();
    // Said to be two, only one there: shown as the words they are.
    expect(readComments(addComments('', [one]).replace('1 条', '2 条'))).toBeUndefined();
  });

  it('a comment over very many lines carries the first and says how many more', () => {
    const long = { ...one, from: 1, to: 200, code: Array.from({ length: 200 }, (_, i) => `line ${String(i + 1)}`).join('\n') };
    const words = addComments('', [long]);
    expect(words).toContain('line 40\n… 160 more lines\n```');
    expect(words).not.toContain('line 41');
    expect(readComments(words)?.comments[0]).toMatchObject({ path: one.path, from: 1, to: 200, words: one.words });
  });
});
