import { describe, expect, it } from 'vitest';

import type { NoteEntry } from '@sccode/session/protocol';

import { bare, failingWords, fileWords, keeps, liveAfter, nextTo, onlyBeneath, pieces, noteRefusal, rowsOf, tidyWhy, type Gone } from './notesrows.ts';

const entry = (text: string, more: Partial<NoteEntry> = {}): NoteEntry => ({ line: `- 2026-12-20 · fact · ${text} · from s#1`, text, date: '2026-12-20', kind: 'fact', ...more });
const [a, b, c] = [entry('A'), entry('B'), entry('C')];
const gone = (one: NoteEntry, next?: NoteEntry): Gone => ({ section: 'person', entry: one, ...(next === undefined ? {} : { next: next.line }) });
const said = (rows: ReturnType<typeof rowsOf>): string => rows.map((row) => (row.gone === true ? `(${row.entry.text})` : row.entry.text)).join('');

describe('the notes of a section, as rows', () => {
  it('the latest first; two lines alike are two rows', () => {
    const rows = rowsOf([a, b, b], []);
    expect(said(rows)).toBe('BBA');
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
  });

  it('one taken out stays where it stood, whichever of its neighbours went first', () => {
    expect(said(rowsOf([a, c], [gone(b, c)]))).toBe('C(B)A');
    // B, then A, whose next was B's place by then; and the other way round.
    expect(said(rowsOf([c], [gone(b, c), gone(a, b)]))).toBe('C(B)(A)');
    expect(said(rowsOf([c], [gone(a, b), gone(b, c)]))).toBe('C(B)(A)');
    expect(said(rowsOf([a, b], [gone(c)]))).toBe('(C)BA');
    // Back in the file by another way: a note like any other.
    expect(said(rowsOf([a, b, c], [gone(b, c)]))).toBe('CBA');
    expect(said(rowsOf([], [gone(a)]))).toBe('(A)');
  });

  it('by their day, whatever their place in the file; a line without one goes with the line above it', () => {
    const on = (text: string, date: string): NoteEntry => entry(text, { date, line: `- ${date} · fact · ${text}` });
    const [old, late, moved] = [on('old', '2026-12-01'), on('late', '2026-12-20'), on('moved', '2026-12-05')];
    const hand: NoteEntry = { line: 'by hand', text: 'hand' };
    const rows = rowsOf([old, hand, late, moved], []);
    expect(rows.map((row) => row.entry.text)).toEqual(['late', 'moved', 'hand', 'old']);
    // What stands under a line is what stands under it in the file.
    expect(nextTo(rows, rows[0]!.key)).toBe(moved.line);
    expect(liveAfter(rows, rows[2]!.key)).toBe(late.line);
    expect(nextTo(rows, rows[1]!.key)).toBeUndefined();
    expect(rowsOf([hand, old], []).map((row) => row.entry.text)).toEqual(['old', 'hand']);
  });

  it('put back, it goes before the nearest that is still there', () => {
    const rows = rowsOf([c], [gone(b, c), gone(a, b)]);
    expect(liveAfter(rows, rows.at(-1)!.key)).toBe(c.line);
    expect(liveAfter(rows, rows[1]!.key)).toBe(c.line);
    expect(liveAfter(rows, rows[0]!.key)).toBeUndefined();
  });
});

describe('looking for a note', () => {
  const note = entry('分页默认每页 20 条', { kind: 'decision', quote: '默认二十条', title: '给列表加分页', files: [{ path: 'src/api/List.ts' }] });
  it('every word, in what it says, the words it rests on, the session or its files; and its kind', () => {
    expect(keeps(note, [], 'all')).toBe(true);
    expect(keeps(note, ['分页', '20'], 'all')).toBe(true);
    expect(keeps(note, ['二十'], 'all')).toBe(true);
    expect(keeps(note, ['给列表'], 'all')).toBe(true);
    expect(keeps(note, ['list.ts'], 'all')).toBe(true);
    expect(keeps(note, ['分页', '没有'], 'all')).toBe(false);
    expect(keeps(note, ['分页'], 'decision')).toBe(true);
    expect(keeps(note, ['分页'], 'fact')).toBe(false);
    expect(keeps({ line: 'by hand', text: 'by hand' }, [], 'fact')).toBe(false);
  });

  it('says when it was found by what it rests on, not by its own words', () => {
    expect(onlyBeneath(note, ['二十条'])).toBe(true);
    expect(onlyBeneath(note, ['分页', 'list.ts'])).toBe(true);
    expect(onlyBeneath(note, ['分页'])).toBe(false);
    expect(onlyBeneath(note, ['没有'])).toBe(false);
    expect(onlyBeneath(note, [])).toBe(false);
  });

  it('is found by words that go over the marks of code, as it reads and as it is written', () => {
    const note = entry('先用 `pnpm test` 检查');
    expect([['用 pnpm test'], ['用 `pnpm'], ['用 npm']].map((words) => keeps(note, words, 'all'))).toEqual([true, true, false]);
    expect(onlyBeneath(note, ['用 pnpm test'])).toBe(false);
  });

  it('its words without the marks, for where nothing can be drawn; a mark that is not closed stays', () => {
    expect(bare('构建目标写在 `vite.config.ts` 的 `build.target`')).toBe('构建目标写在 vite.config.ts 的 build.target');
    expect(bare('反引号 ` 只有一个')).toBe('反引号 ` 只有一个');
  });

  it('what it says in pieces: code between marks, the words looked for wherever they are', () => {
    expect(pieces('用 `pnpm test`，不用 npm', [])).toEqual([{ text: '用 ' }, { text: 'pnpm test', code: true }, { text: '，不用 npm' }]);
    expect(pieces('用 `pnpm test`，不用 npm', ['npm'])).toEqual([{ text: '用 ' }, { text: 'p', code: true }, { text: 'npm', code: true, mark: true }, { text: ' test', code: true }, { text: '，不用 ' }, { text: 'npm', mark: true }]);
    // Over the marks, on both sides of them.
    expect(pieces('先用 `pnpm test` 检查', ['用 pnpm'])).toEqual([{ text: '先' }, { text: '用 ', mark: true }, { text: 'pnpm', code: true, mark: true }, { text: ' test', code: true }, { text: ' 检查' }]);
    expect(pieces('一个 ` 不成对', [])).toEqual([{ text: '一个 ` 不成对' }]);
    expect(pieces('``空``', [])).toEqual([{ text: '``空``' }]);
  });
});

describe('a tidying, in the window’s words', () => {
  it('why it was not applied', () => {
    expect(tidyWhy('nothing needed doing')).toBe('没有需要整理的内容');
    expect(tidyWhy('the notes changed while the draft was made')).toBe('整理期间笔记有修改');
    expect(tidyWhy('the model did not answer: 429')).toBe('模型没有回复：429');
    expect(tidyWhy('no model is set up')).toBe('尚未设置模型');
    expect(tidyWhy('there are no notes to tidy')).toBe('暂无可整理的笔记');
    expect(tidyWhy('no draft could be read from the answer')).toBe('模型的回复无法读取');
    expect(tidyWhy('a correction is never let go')).toBe('整理结果不符合规则');
  });

  it('since when no notes are added, and why, in one line', () => {
    const since = new Date(2026, 11, 20, 9, 5).toISOString();
    const now = new Date(2026, 11, 23, 10, 0);
    expect(failingWords({ since, why: 'service', said: 'connect ECONNREFUSED 10.0.0.1:443' }, now)).toBe('从 12-20 09:05 起未能记录 · 模型没有回复：连接被拒绝');
    expect(failingWords({ since, why: 'service', said: 'HTTP 401 invalid api key' }, now)).toBe('从 12-20 09:05 起未能记录 · 模型没有回复：HTTP 401 invalid api key');
    expect(failingWords({ since, why: 'answer' }, now)).toBe('从 12-20 09:05 起未能记录 · 模型的回复无法读取');
    expect(failingWords({ since, why: 'notes', said: "EACCES: permission denied, open '/h/notes/person.md'" }, now)).toBe('从 12-20 09:05 起未能记录 · 笔记文件无法写入：没有访问权限');
  });

  it('why the person’s change was not made; what is not known here as the host says it', () => {
    expect(noteRefusal('a note is at most 400 characters')).toBe('一条笔记最多 400 个字符');
    expect(noteRefusal('it is noted already')).toBe('已有相同的笔记');
    expect(noteRefusal('it holds what looks like a key or a password, and notes go to the model with every session')).toContain('密钥');
    expect(noteRefusal('that note is not there any more')).toBe('该笔记已不在文件中');
    expect(noteRefusal('EACCES: permission denied')).toBe('EACCES: permission denied');
  });

  it('a notes file by the name of its section, a project’s by the project', () => {
    const project = { name: 'shop', path: '/h/notes/projects/shop-1a2b3c4d.md' };
    expect(fileWords('person.md', project)).toBe('用户信息');
    expect(fileWords('self.md', project)).toBe('协作约定');
    expect(fileWords('projects/shop-1a2b3c4d.md', project)).toBe('项目 · shop');
    expect(fileWords('projects/other-1a2b3c4d.md', project)).toBe('项目 · other');
  });
});
