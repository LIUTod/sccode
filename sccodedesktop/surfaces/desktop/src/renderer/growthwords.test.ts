import type { GrowthStep, GrowthView } from '@sccode/session/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { depthOf, endedWords, foundWhen, isHeading, learnt, lineRefusal, linesOf, lineWords, marked, noteLine, percentOf, plain, refusedWords, stepTitle, together } from './growthwords.ts';
import { setPrefs } from './prefs.ts';

afterEach(() => setPrefs({ language: 'zh' }));

const step = (over: Partial<GrowthStep>): GrowthStep => ({ id: 'x', at: '2026-12-20T09:15:00Z', kind: 'other', message: '', words: [], files: [], ...over });

describe('how it grows, in words', () => {
  it('why a draft was not used; the model\'s own reason as it wrote it, one not known here as unreadable', () => {
    expect(refusedWords('nothing in the notes belongs in it: 只和一个项目有关')).toBe('笔记中没有需要更新的内容：只和一个项目有关');
    expect(refusedWords('it takes out a line the person wrote: "- Mine."')).toBe('会删除手动编写的内容');
    expect(refusedWords('it adds 1200 characters; at most 1000')).toBe('改动过大');
    expect(refusedWords('stopped before the draft was done')).toBe('更新中断');
    expect(refusedWords('no draft could be read from the answer')).toBe('内容无法读取');
  });

  it('a step by what is so since: the note, the first new line of the seed and how many, what a skill became', () => {
    expect(stepTitle(step({ kind: 'note', message: 'remember (fact): 使用 pnpm', notes: [{ kind: 'fact', text: '使用 pnpm' }] }))).toBe('使用 pnpm');
    expect(stepTitle(step({ kind: 'note', message: 'the person forgot (fact): 使用 pnpm', notes: [{ kind: 'fact', text: '使用 pnpm' }] }))).toBe('删除笔记：使用 pnpm');
    expect(stepTitle(step({ kind: 'note', message: 'the person put a note back: 使用 pnpm', notes: [{ kind: 'fact', text: '使用 pnpm' }] }))).toBe('恢复笔记：使用 pnpm');
    const trial = { id: 't', at: '', by: 'program', began: 'again', why: 'w', words: [], of: 30, against: [] } as const;
    expect(stepTitle(step({ kind: 'seed', trial: { ...trial, lines: [{ put: '- 先说结论。', notes: [0] }, { put: '- 再说依据。', notes: [0] }, { take: '- 旧的。' }] } }))).toBe('先说结论，等 2 处');
    expect(stepTitle(step({ kind: 'seed', trial: { ...trial, lines: [{ take: '- 旧的。' }] } }))).toBe('删除：旧的。');
    expect(stepTitle(step({ kind: 'seed', by: 'person', message: 'the person changed the seed' }))).toBe('手动修改行为准则');
    const found = step({ kind: 'seed', message: 'changes found after turn 3 of session s' });
    expect([stepTitle(found), foundWhen(found)]).toEqual(['行为准则有修改', '在第 3 轮后发现']);
    expect(foundWhen({ ...found, by: 'person' })).toBeUndefined();
    expect(foundWhen({ kind: 'note', message: 'changes found during turn 3 of session s' })).toBe('在第 3 轮期间发现');
    const file = (lines: { kind: 'add' | 'del'; text: string }[]) => ({ path: 'skills/release/SKILL.md', lines, more: 0 });
    expect(stepTitle(step({ kind: 'skill', skill: 'release', files: [file([{ kind: 'add', text: '---' }, { kind: 'add', text: 'name: release' }])] }))).toBe('新增技能 release');
    expect(stepTitle(step({ kind: 'skill', skill: 'release', files: [file([{ kind: 'add', text: '4. One more.' }])] }))).toBe('修改技能 release');
    expect(stepTitle(step({ kind: 'skill', skill: 'release', did: 'off', by: 'person' }))).toBe('手动停用技能 release');
    expect(stepTitle(step({ kind: 'skill', skill: 'release', did: 'back', by: 'person' }))).toBe('恢复技能 release');
    const aside = { id: 'a', at: '2026-12-20T09:15:00Z', skill: 'release', used: { turns: 9, undone: 4, stopped: 0, corrected: 0, bad: 4 }, others: { turns: 40, undone: 2, stopped: 0, corrected: 0, bad: 2 }, against: [] };
    expect(stepTitle(step({ kind: 'aside', skill: 'release', aside }))).toBe('技能 release 已自动停用');
    expect(stepTitle(step({ kind: 'aside', skill: 'release', aside: { ...aside, former: 'f00' } }))).toBe('技能 release 已恢复到之前的版本');
  });

  it('the turns that counted: those of one thing side by side, each after the first saying so; lines kept before that stand alone', () => {
    const turn = (session: string, n: number, same?: number) => ({ session, turn: n, why: ['undone'] as const, ...(same === undefined ? {} : { same }) });
    const rows = together([turn('a', 2), turn('b', 7), turn('a', 3, 2), turn('b', 6, 7), turn('b', 9)]);
    expect(rows.map((one) => `${one.session}${String(one.turn)}${one.with ? '+' : ''}`)).toEqual(['a2', 'a3+', 'b7', 'b6+', 'b9']);
  });

  it('how a trial ended and why, in turns; ended early when it is clear already', () => {
    const count = (turns: number, bad: number) => ({ turns, bad, undone: 0, stopped: bad, corrected: 0 });
    const ended = (to: 'kept' | 'back' | 'person', by: 'ruler' | 'person') => ({ at: '', to, by });
    expect(endedWords({ ended: ended('kept', 'ruler'), before: count(30, 2), after: count(30, 1), of: 30 })).toBe('试行 30 轮，撤销、停止或纠正 1 次（试行前 30 轮 2 次），已保留。');
    expect(endedWords({ ended: ended('back', 'ruler'), before: count(30, 0), after: count(10, 5), of: 30 })).toBe('试行到第 10 轮，撤销、停止或纠正已达 5 次（试行前 30 轮 0 次），次数过多，提前改回。');
    expect(endedWords({ ended: ended('back', 'ruler'), before: count(0, 0), after: count(30, 3), of: 30 })).toContain('（试行前没有可比较的对话），次数过多，已改回。');
    expect(endedWords({ ended: ended('back', 'person'), before: count(30, 0), after: count(3, 1), of: 30 })).toBe('试行到第 3 轮时手动改回。');
    expect(endedWords({ ended: ended('person', 'person'), before: count(30, 0), after: count(4, 0), of: 30 })).toContain('使用修改后的内容');
    // Still running: nothing to say of how it ended.
    expect(endedWords({ before: count(30, 0), after: count(3, 1), of: 30 })).toBeUndefined();
  });

  it('a line of the notes as its kind and what it says; a line of the seed without its mark; a share', () => {
    expect(noteLine('- 2026-12-06 · correction · 先列出 · 将修改的文件。 · said "先列出 · 别改" · from second#1')).toEqual({ kind: 'correction', text: '先列出 · 将修改的文件。' });
    expect(noteLine('- 2026-12-06 · fact · uses pnpm')).toEqual({ kind: 'fact', text: 'uses pnpm' });
    expect(noteLine('- 2026-12-06 · fact · uses pnpm · by the person')).toEqual({ kind: 'fact', text: 'uses pnpm' });
    expect(noteLine('- 2026-12-06 · environment · vitest runs them · files: package.json@0a1b2c3d')).toEqual({ kind: 'environment', text: 'vitest runs them' });
    expect(noteLine('- 2026-12-06 · fact · uses pnpm · said "pnpm" · from a#1 · by review')).toEqual({ kind: 'fact', text: 'uses pnpm' });
    expect(noteLine('# Notes')).toBeUndefined();
    expect([plain('- One.'), plain('2. Two.'), plain('## Work')]).toEqual(['One.', 'Two.', 'Work']);
    expect([percentOf({ bad: 1, turns: 6 }), percentOf({ bad: 0, turns: 0 })]).toEqual(['17%', '0%']);
  });
});

describe('the way of working, line by line', () => {
  const rowsOf = (text: string) => text.split('\n').map((text, at) => ({ at, text }));

  it('only what the agent is told is a line of it: no blank ones, no notes about the file', () => {
    expect(linesOf(rowsOf('<!-- made of\ncorrections -->\n\n## Answers\n- First.\n<!-- one line -->\n  - Within it.\n')).map(({ at, text }) => [at, text])).toEqual([[3, '## Answers'], [4, '- First.'], [6, '  - Within it.']]);
  });

  it('a heading and how far in a line stands', () => {
    expect([isHeading('## Answers'), isHeading('- First.'), isHeading('#tag')]).toEqual([true, false, false]);
    expect(['- a', '  - a', '\t- a', '          - a'].map(depthOf)).toEqual([0, 1, 1, 3]);
  });

  it('the words written for a line keep the mark it had; a new one is one of a list', () => {
    expect(marked(' Second. ', '  - First.')).toBe('  - Second.');
    expect(marked('Second.', '3. First.')).toBe('3. Second.');
    expect(marked('Answers, short', '## Answers')).toBe('## Answers, short');
    expect(marked('Second.', 'First.')).toBe('Second.');
    expect(marked('First.')).toBe('- First.');
  });

  it('where a line comes from: its trial and how that went; none for one written by hand, or still on trial', () => {
    const count = (bad: number, turns = 30) => ({ turns, undone: 0, stopped: 0, corrected: bad, bad });
    const from = { id: 't', at: '2025-03-01T10:00:00Z', by: 'program' as const, began: 'again' as const, words: [], of: 30 };
    expect(lineWords({ at: 0, text: '- a' })).toEqual([]);
    expect(lineWords({ at: 0, text: '- a', from })).toEqual([]);
    expect(lineWords({ at: 0, text: '- a', from: { ...from, ended: { at: '2025-03-09T10:00:00Z', to: 'kept', by: 'ruler' }, before: count(3), after: count(1) } })).toEqual([expect.stringMatching(/ 起保留$/), '撤销、停止、纠正：每 30 轮 3 次 → 1 次']);
    expect(lineWords({ at: 0, text: '- a', from: { ...from, ended: { at: '2025-03-09T10:00:00Z', to: 'kept', by: 'ruler' }, before: count(3), after: count(1, 5) } })[1]).toBe('撤销、停止、纠正的比例：10% → 20%');
    // Ended by a change of the person's: it stands, and nothing was found out about it.
    expect(lineWords({ at: 0, text: '- a', from: { ...from, ended: { at: '2025-03-09T10:00:00Z', to: 'person', by: 'person' }, before: count(3), after: count(1, 5) } })).toEqual([expect.stringMatching(/ 提前结束试行，没有比较结果$/)]);
  });

  it('what it comes to: each line of a trial counted; a skill that is in use again is not one that was not kept', () => {
    const from = (id: string) => ({ id, at: '2025-03-01T10:00:00Z', by: 'program' as const, began: 'gathered' as const, words: [], of: 30 });
    const seed = { path: '', text: '', rows: [{ at: 0, text: '## Answers', from: from('t') }, { at: 1, text: '- Mine.' }, { at: 2, text: '- Kept.', from: from('s') }, { at: 3, text: '- One.', from: from('t') }, { at: 4, text: '- Two.', from: from('t') }] };
    const trial = { ...from('t'), why: '', lines: [], against: [] };
    expect(learnt({ seed, trial }, [])).toEqual({ lines: 4, tried: 2, back: 0 });
    expect(learnt({ seed }, [])).toEqual({ lines: 4, tried: 0, back: 0 });
    // One that only takes lines out has none of its own.
    expect(learnt({ seed: { ...seed, rows: seed.rows.slice(0, 3) }, trial: { ...trial, id: 'u' } }, [])).toEqual({ lines: 2, tried: 0, back: 0 });
    const back = step({ kind: 'seed', trial: { ...trial, ended: { at: '', to: 'back', by: 'ruler' } }, back: { at: '' } });
    expect(learnt({ seed }, [back, step({ kind: 'aside', skill: 'a' }), step({ kind: 'aside', skill: 'b', back: { at: '' } }), step({ kind: 'skill' })]).back).toBe(2);
  });

  it('why a line could not be changed, in the window\'s words; one not known here as it was said', () => {
    expect(lineRefusal('that line is not there any more')).toBe('该行已不在文件中');
    expect(lineRefusal('the seed would be 9000 characters; at most 8000')).toBe('行为准则最多 8000 个字符');
    expect(lineRefusal('disk full')).toBe('disk full');
  });
});
