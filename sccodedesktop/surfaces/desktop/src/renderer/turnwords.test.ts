import { describe, expect, it } from 'vitest';

import type { Item, TurnView } from '@sccode/session/transcript';

import { addComments } from './comments.ts';
import { setPrefs } from './prefs.ts';
import { askedOf } from './turnwords.ts';

type Words = Extract<Item, { kind: 'words' }>;
const words = (who: Words['who'], text: string, more: Partial<Words> = {}): Words => ({ kind: 'words', who, parts: [{ type: 'text', text }], line: 1, ...more });
const asked = (items: readonly Item[], more: Partial<TurnView> = {}): string => askedOf({ items, ...more });

describe('what a turn was for, in one line', () => {
  setPrefs({ language: 'zh' });

  it('the person’s words, on one line and no longer than a row can show', () => {
    expect(asked([words('person', '  Add a limit\n\nof five seconds. ')])).toBe('Add a limit of five seconds.');
    expect(asked([words('lead', 'Check the timeouts.')])).toBe('Check the timeouts.');
    expect(asked([words('person', 'x'.repeat(500))])).toHaveLength(120);
  });

  it('what the program began it with, in the window’s words and never in the model’s', () => {
    expect(asked([words('app', 'The goal the person set: Ship it.\nTurn 1 of it. Left: 1 turns after this one.')])).toBe('目标 · 第 1/2 轮');
    expect(asked([words('app', 'Background job c10.1 was stopped (by the person) after 3 s: npm run dev\nIt printed nothing.')])).toBe('后台命令已停止 · npm run dev');
    expect(asked([words('app', 'Turn 16 was cut off at 2026-01-01T00:00:00.000Z: the model service gave no answer (it is overloaded).\nThe person chose to go on with it; it is now 2026-01-01T00:01:00.000Z.')])).toBe('继续第 16 轮');
    expect(asked([words('app', 'A scheduled task (every day at 09:00, set up 2026-01-01). No one is watching this run. Check the\ndependencies.')])).toBe('定时任务：Check the dependencies.');
  });

  it('what only the model needs does not stand in front of the person’s words, nor alone', () => {
    const told = words('app', 'Since this part of the conversation began, some of what you were told at its start has changed.');
    expect(asked([told, words('person', 'Go on.')])).toBe('Go on.');
    expect(asked([told])).toBe('');
  });

  it('a turn asked again has no words of its own: it says which it repeats', () => {
    expect(asked([], { again: 14 })).toBe('重试第 14 轮');
    // Words added while it ran are not what it was for.
    expect(asked([{ kind: 'work', calls: [], line: 2 }, words('person', 'Also the docs.', { line: 3 })], { again: 14 })).toBe('重试第 14 轮');
  });

  it('sent without words: what went with them', () => {
    expect(asked([{ ...words('person', ''), parts: [{ type: 'image', path: 'files/a.png', mime: 'image/png' }] }])).toBe('图片');
    expect(asked([{ ...words('person', ''), parts: [{ type: 'file', path: '/w/notes/plan.md' }] }])).toBe('plan.md');
    expect(asked([{ ...words('person', ''), parts: [{ type: 'text', name: 'element:button Save', text: 'It is 40 × 20' }, { type: 'image', path: 'files/b.png', name: 'element.png' }] }])).toBe('按钮「Save」');
    // A long text brought along is not what was said.
    expect(asked([{ ...words('person', ''), parts: [{ type: 'text', text: 'Read it.' }, { type: 'text', name: 'log.txt', text: 'line\n'.repeat(40) }] }])).toBe('Read it.');
  });

  it('comments on changes: the words before them, or how many there are', () => {
    const comment = { path: 'a.ts', side: 'new', from: 3, to: 3, code: 'const a = 1;', words: 'Why one?' } as const;
    expect(asked([words('person', addComments('Two things.', [comment]))])).toBe('Two things.');
    expect(asked([words('person', addComments('', [comment, { ...comment, from: 9, to: 9 }]))])).toBe('对改动的意见 · 2 条');
  });
});
