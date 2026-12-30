import type { SessionSummary } from '@sccode/session/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { wordsOf, type SearchHit } from './found.ts';
import type { FoundItem, Looked } from './foundrows.ts';
import type { HistoryItem, Listed } from './historyrows.ts';
import { commandsOf } from './slash.ts';
import { eachAlone } from './storekit.ts';

eachAlone();
// The windows themselves need a page to stand on; here only what they are called counts.
const shown = vi.hoisted((): (string | undefined)[] => []);
vi.mock('./panels.tsx', () => ({ showMemory: () => {}, showSkill: (path: string | undefined) => void shown.push(path), TITLES: { projects: '项目', memory: '记忆', skills: '技能', tasks: '任务|window', usage: '用量', grown: '自进化记录', settings: '设置' } }));
let foundRows: typeof import('./foundrows.ts').foundRows;
let foundIn: typeof import('./foundrows.ts').foundIn;
beforeEach(async () => void ({ foundRows, foundIn } = await import('./foundrows.ts')));

const one = (id: string, title: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title, updated: '2026-12-23T01:00:00.000Z', running: false, turn: 1, ...more });
const hit = (session: string, turn = 1, more: Partial<SearchHit> = {}): SearchHit => ({ session, title: session, began: '', project: '/w/shop', turn, at: `2026-12-22T01:00:0${String(turn % 10)}.000Z`, who: 'agent', snippet: { text: `…${session} ${String(turn)}…`, marks: [] }, ...more });
const looked = (query: string, more: Partial<Looked> = {}): Looked => ({ query, words: wordsOf(query), summaries: [], narrowed: false, choosing: false, said: { hits: [] }, more: {}, open: {}, projects: [], memory: undefined, here: '/w/shop', functions: [], ...more });
const said = (items: readonly (HistoryItem | FoundItem)[]): string[] => items.map((item) => (item.kind === 'head' ? `# ${item.name}${item.note === undefined ? '' : ` ${item.note}`}` : item.kind === 'session' ? item.summary.id : item.kind === 'hit' ? `${item.run === true ? '- ' : ''}${item.hit.session}#${String(item.hit.turn)}` : item.kind === 'hits' || item.kind === 'runs' ? `= ${item.key}` : item.kind === 'rest' ? `… ${String(item.n)}` : item.key));

const summaries = [one('a', '定时分页'), one('n1', '夜间', { titleBy: 'schedule' }), one('n2', '夜间', { titleBy: 'schedule' }), one('b', '登录')];

describe('what words find, as rows', () => {
  it('sessions, what was said, then the rest, always in this order; a window by another name it has', () => {
    const items = foundRows(looked('定时', { summaries, said: { hits: [hit('b')] }, projects: [{ path: '/w/定时', there: true } as Looked['projects'][number]] }));
    expect(said(items).slice(0, 7)).toEqual(['# 会话 1', 'a', '# 对话内容 1', 'b#1', '# 项目', 'p:/w/定时', '# 功能']);
    expect(said(items)).toContain('w:tasks');
  });
  it('until the first answer of what was said, nothing stands under it that it would move', () => {
    expect(said(foundRows(looked('定时', { summaries, said: undefined })))).toEqual(['# 会话 1', 'a', '# 对话内容 搜索中…']);
  });
  it('while only some sessions are looked through, or several are chosen: nothing but sessions, and only those', () => {
    const hits = { said: { hits: [hit('b'), hit('gone')] } };
    expect(said(foundRows(looked('定时', { summaries, narrowed: true, ...hits })))).toEqual(['# 会话 1', 'a', '# 对话内容 1', 'b#1']);
    expect(said(foundRows(looked('定时', { summaries, choosing: true })))).toEqual(['# 会话 1', 'a']);
  });
  it('the places count the sessions found, by name or by what was said, each once', () => {
    const its = [one('a', '定时分页', { last: { state: 'failed' } } as Partial<SessionSummary>), one('b', '登录', { running: true }), one('c', '分页的说明', { running: true })];
    const all: Listed = { summaries: its, deleted: [{ id: 'z', title: '定时清理' }, { id: 'y', title: '别的' }] as unknown as Listed['deleted'], waiting: [], unread: new Set() };
    const found = foundIn(all, wordsOf('定时'), undefined);
    expect([found.summaries.map((summary) => summary.id), found.deleted.map((view) => view.id)]).toEqual([['a'], ['z']]);
    expect(foundIn(all, wordsOf('定时'), { hits: [hit('b'), hit('b', 2)] }).summaries.map((summary) => summary.id)).toEqual(['a', 'b']);
  });
  it('what several runs of a task said is one row that opens; what a member said is of the session it works for', () => {
    const hits = [hit('n1'), hit('n2'), hit('m', 1, { member: { name: 'api', lead: 'b' } } as Partial<SearchHit>)];
    const closed = foundRows(looked('xyz', { summaries, said: { hits } }));
    const fold = (closed.find((item) => item.kind === 'hits') as { fold: string }).fold;
    expect(said(closed)).toEqual(['# 对话内容 3', `= ${fold}`, 'm#1']);
    expect(said(foundRows(looked('xyz', { summaries, said: { hits }, open: { [fold]: true } })))).toEqual(['# 对话内容 3', `= ${fold}`, '- n1#1', '- n2#1', 'm#1']);
  });
  it('shows a few of many, and how many more there are', () => {
    const many = Array.from({ length: 20 }, (_, n) => one(`s${String(n)}`, `分页 ${String(n)}`));
    const hits = Array.from({ length: 20 }, (_, n) => hit(`h${String(n)}`));
    const items = said(foundRows(looked('分页', { summaries: many, said: { hits } })));
    expect(items.filter((row) => row.startsWith('…'))).toEqual(['… 14', '… 12']);
    expect(said(foundRows(looked('分页', { summaries: many, said: { hits }, more: { titles: true, said: true } }))).filter((row) => row.startsWith('…'))).toEqual([]);
    // Every row has a key of its own: the one gone to is found by it.
    const keys = foundRows(looked('分页', { summaries: many, said: { hits } })).map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('a skill is gone to in its window; what puts it to use stands at its end', () => {
    const skill = { name: 'release notes', description: 'writes them', path: '/home/skills/release-notes/SKILL.md' };
    const items = foundRows(looked('release', { memory: { skills: [skill] } as unknown as NonNullable<Looked['memory']>, functions: commandsOf([skill], { session: true, turns: true, open: true, running: false }) }));
    const row = items.find((item) => item.key === 'f:skill:release notes');
    expect(row).toMatchObject({ before: '技能', also: { name: '使用' } });
    (row as { run: () => void }).run();
    expect(shown).toEqual([skill.path]);
  });
});
