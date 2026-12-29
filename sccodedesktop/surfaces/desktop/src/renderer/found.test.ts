import type { SessionSummary } from '@sccode/session/protocol';
import { describe, expect, it } from 'vitest';

import { getPrefs } from './prefs.ts';
import { notesFound, projectsFound, saidGroups, sayable, settingNow, settingsFound, titlesFound, wordsOf, type SearchHit } from './found.ts';

const one = (id: string, title: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title, updated: '2026-12-23T01:00:00.000Z', running: false, turn: 1, ...more });

describe('what words find', () => {
  it('takes words apart by spaces, and keeps those between quotes together', () => {
    expect(wordsOf('  Login  timeout ')).toEqual(['login', 'timeout']);
    expect(wordsOf('"page size" 20')).toEqual(['page size', '20']);
    expect(wordsOf('“每页 20 条” 分页')).toEqual(['每页 20 条', '分页']);
    expect(wordsOf('"half open')).toEqual(['"half', 'open']);
    expect(wordsOf('   ')).toEqual([]);
  });

  const summaries = [one('a', '给列表加分页'), one('b', '分页读取导出', { archived: '2026-12-01T00:00:00.000Z' }), one('c', '修复登录超时'), one('d', '列表分页的测试')];
  it('finds sessions whose title holds every word, then by the name of their project, the archived ones last', () => {
    const ids = (query: string): string[] => titlesFound([...summaries, one('e', '导出', { project: '/w/分页' })], wordsOf(query)).map((found) => found.id);
    expect(ids('分页')).toEqual(['a', 'd', 'e', 'b']);
    expect(ids('分页 列表')).toEqual(['a', 'd']);
    expect(ids('分页 导出')).toEqual(['e', 'b']);
    expect(ids('')).toEqual([]);
  });

  it('says a session once: what was said in it is left out where that is only its title again', () => {
    const hit = (session: string, turn: number, text: string): SearchHit => ({ session, title: summaries.find((summary) => summary.id === session)!.title, began: '', project: '/w/shop', turn, at: '2026-12-22T01:00:00.000Z', who: 'person', snippet: { text, marks: [] } });
    const hits = [hit('a', 1, '给`列表`加分页'), hit('a', 2, '导出也改为分页'), hit('c', 1, '分页时登录超时')];
    expect(sayable(hits, new Set(['a'])).map((one) => [one.session, one.turn])).toEqual([['a', 2], ['c', 1]]);
    expect(sayable(hits, new Set()).length).toBe(3);
  });

  it('what was said in several runs of one task stands together, where the first of it does', () => {
    const hit = (session: string, turn = 1): SearchHit => ({ session, title: session, began: '', project: '/w/shop', turn, at: '2026-12-22T01:00:00.000Z', who: 'agent', snippet: { text: '', marks: [] } });
    const its = saidGroups([hit('n1'), hit('a'), hit('n2'), hit('a', 2), hit('w')], ({ session }) => (session.startsWith('n') ? 'nightly' : session === 'w' ? 'weekly' : undefined));
    expect(its.map((group) => [group.fold, group.its.map((one) => `${one.session}#${String(one.turn)}`).join(' ')])).toEqual([['said:nightly', 'n1#1 n2#1'], [undefined, 'a#1'], [undefined, 'a#2'], [undefined, 'w#1']]);
  });

  it('finds projects by their name, or by the whole path once a slash is typed', () => {
    const projects = [{ path: '/w/shop', there: true, sessions: 2 }, { path: '/w/api', there: true, sessions: 1 }];
    expect(projectsFound(projects, wordsOf('AP')).map((hit) => hit.project.path)).toEqual(['/w/api']);
    expect(projectsFound(projects, wordsOf('w')).length).toBe(0);
    expect(projectsFound(projects, wordsOf('/w')).length).toBe(2);
  });

  it('finds notes, with the turn each came from', () => {
    const text = '# About the shop\n- 2026-12-21 · decision · 列表接口分页：默认每页 20 条 · said "默认每页 20 条" · from 20261221T010203Z-0a1b#2\n- 2026-12-20 · fact · uses pnpm · from x#1\n';
    expect(notesFound([{ text, where: '项目' }], wordsOf('分页'))).toEqual([{ text: { text: '列表接口分页：默认每页 20 条', marks: [[4, 6]] }, kind: 'decision', where: '项目', date: '2026-12-21', from: { session: '20261221T010203Z-0a1b', turn: 2 } }]);
  });

  it('finds settings by their name, their note, their section, or another word for them, in either language', () => {
    // Named so first, then those only described so.
    expect(settingsFound(wordsOf('界面')).map((hit) => hit.name.text).slice(0, 3)).toEqual(['界面大小', '界面语言', '对话字号']);
    // By the names it had.
    for (const had of ['壁纸可见度', '壁纸透明度', '通透度', 'opacity']) expect(settingsFound(wordsOf(had)).map((hit) => hit.name.text)).toContain('底色遮罩');
    expect(settingsFound(wordsOf('dark')).map((hit) => hit.name.text)).toContain('主题');
    expect(settingsFound([])).toEqual([]);
  });

  it('says what a setting is set to now; nothing for one the window does not keep', () => {
    const prefs = { ...getPrefs(), zoom: 1.1, theme: 'light' as const, stay: false };
    expect((['theme', 'zoom', 'stay'] as const).map((id) => settingNow(id, prefs))).toEqual(['浅色', '110%', '已关闭']);
    expect(settingNow('home', prefs)).toBeUndefined();
  });
});
