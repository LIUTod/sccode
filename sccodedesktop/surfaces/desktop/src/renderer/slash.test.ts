import { afterEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { apart, chipWords, commandNamed, commandsOf, completed, menuFor, narrowed, plusOf, typedCommand, type Fn, type Has, type Lists, type Menu } from './slash.ts';

const SKILLS = [
  { name: 'release-notes', description: '根据提交记录整理版本说明' },
  { name: 'db-migrate', description: '生成数据库迁移文件并检查能否回滚' },
  { name: 'review', description: '按清单审阅' },
];
const ALL: Has = { session: true, turns: true, open: true, running: true };
const LISTS: Lists = {
  goal: [{ value: 'pause', name: '暂停' }, { value: 'resume', name: '继续' }, { value: 'end', name: '结束' }],
  models: [{ value: 'main', name: 'large-2026', hint: 'main' }, { value: 'fast', name: 'small-2026', hint: 'fast' }],
  modes: [{ value: 'careful', name: '默认' }, { value: 'ask', name: '自动', also: ['auto'] }, { value: 'trust', name: '完全放行', also: ['full'] }],
  sessions: [{ value: '2026-a', name: '修复登录超时' }],
};
const ids = (items: readonly Fn[]): string[] => items.map((item) => item.id);
const menu = (text: string, has = ALL): Menu => menuFor(typedCommand(text)!, commandsOf(SKILLS, has), LISTS);
/** What Enter would do for what is typed: the first row, and the words given to it. */
const first = (text: string): string => {
  const shown = menu(text);
  return shown.kind === 'unknown' ? `? ${shown.name}` : `${shown.items[0]?.id ?? '-'}${shown.kind === 'words' ? ` ${shown.words}` : ''}`;
};
afterEach(() => setPrefs({ language: 'zh' }));

describe('what is typed after a slash', () => {
  it('is a command at the very start of the input, with the words after it', () => {
    expect(typedCommand('/')).toEqual({ name: '' });
    expect(typedCommand('/压')).toEqual({ name: '压' });
    expect(typedCommand('/goal fix the tests\nall of them')).toEqual({ name: 'goal', words: 'fix the tests\nall of them' });
    expect(typedCommand('/model ')).toEqual({ name: 'model', words: '' });
    expect(typedCommand('look at src/a.ts')).toBeUndefined();
    expect(typedCommand('')).toBeUndefined();
  });

  it('a path that begins with a slash is not one', () => {
    for (const text of ['/Users/me/a.ts is wrong', '/usr/bin', '/etc', '/tmp is full', '/a.ts', '//', '/ x', '/a/b']) expect(typedCommand(text), text).toBeUndefined();
  });
});

describe('the menu', () => {
  it('holds everything, grouped; what needs a session, a turn or work under way is left out without it', () => {
    const all = commandsOf(SKILLS, ALL);
    expect([...new Set(all.map((item) => item.group))]).toEqual(['session', 'skills', 'agent', 'choose', 'look']);
    expect(ids(all).slice(0, 4)).toEqual(['goal', 'aside', 'find', 'compact']);
    const bare = ids(commandsOf([], { session: false, turns: false }));
    for (const id of ['goal', 'aside', 'compact', 'fork', 'export', 'undo', 'clear', 'stop', 'find', 'changes']) expect(bare).not.toContain(id);
    for (const id of ['new', 'resume', 'model', 'mode', 'settings', 'help', 'remember']) expect(bare).toContain(id);
    // A member's session: it can be read, not steered.
    const member = ids(commandsOf([], { session: false, turns: false, open: true }));
    expect(member).toContain('find');
    expect(member).not.toContain('goal');
  });

  it('every row has a command of its own, no two the same, and all of them words', () => {
    const names = commandsOf(SKILLS, ALL).flatMap((item) => [item.command ?? '', ...(item.group === 'skills' ? [] : (item.also ?? []))]);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^(?:[a-z][a-z:-]*|\?)$/);
  });

  it('what fingers already know: other tools’ names for the same things', () => {
    const known: Readonly<Record<string, string>> = { compact: 'compact', clear: 'clear', new: 'new', resume: 'resume', sessions: 'resume', continue: 'resume', model: 'model', effort: 'thinking', permissions: 'mode', rewind: 'undo', undo: 'undo', diff: 'changes', cost: 'usage', usage: 'usage', context: 'context', memory: 'memory', agents: 'members', mcp: 'mcp', config: 'settings', settings: 'settings', theme: 'theme', init: 'init', help: 'help', loop: 'schedule', export: 'export', copy: 'copy', login: 'models', doctor: 'computer', status: 'computer', btw: 'aside', side: 'aside', branch: 'fork', search: 'find' };
    for (const [typed, id] of Object.entries(known)) expect(first(`/${typed}`), typed).toBe(id);
  });

  it('is found by the command’s beginning, the Chinese name, its initials or its sound; the best first', () => {
    expect(first('/comp')).toBe('compact');
    expect(first('/压')).toBe('compact');
    expect(first('/mc')).toBe('mcp');
    expect(first('/上下文')).toBe('context');
    expect(first('/ys')).toBe('compact');
    expect(first('/shunbian')).toBe('aside');
    expect(first('/sz')).toBe('settings');
    expect(first('/REL')).toBe('skill:release-notes');
    expect(first('/回滚')).toBe('skill:db-migrate');
    expect(ids(menu('/压缩').items)).toEqual(['compact']);
    // A command's own name before another's other name.
    expect(ids(narrowed(commandsOf([], ALL), 'mode')).slice(0, 2)).toEqual(['mode', 'model']);
  });

  it('a skill is a command of its own; one named like a command here goes by skill:', () => {
    expect(first('/release-notes since 0.4.0')).toBe('skill:release-notes since 0.4.0');
    expect(first('/review')).toBe('changes');
    expect(first('/skill:review the last commit')).toBe('skill:review the last commit');
  });

  it('words after a space are the command’s; where there is a list they choose from it', () => {
    expect(first('/btw what is this file for')).toBe('aside what is this file for');
    expect(first('/compact keep the API decisions')).toBe('compact keep the API decisions');
    expect(ids(menu('/model ').items)).toEqual(['model=main', 'model=fast']);
    expect(ids(menu('/model fa').items)).toEqual(['model=fast']);
    expect(ids(menu('/model small').items)).toEqual(['model=fast']);
    expect(menu('/model nothing')).toMatchObject({ kind: 'values', items: [] });
    expect(ids(menu('/permissions auto').items)).toEqual(['mode=ask']);
    expect(ids(menu('/resume 登录').items)).toEqual(['resume=2026-a']);
  });

  it('a goal’s words are the goal, unless they are what can be said to one', () => {
    expect(first('/goal fix the tests')).toBe('goal fix the tests');
    expect(first('/goal pause')).toBe('goal=pause');
    expect(first('/goal pause the import when it fails')).toBe('goal pause the import when it fails');
    expect(first('/goal ')).toBe('goal ');
  });

  it('no command of that name: the nearest, and sending it as text', () => {
    expect(ids(menu('/comapct').items)).toEqual(['compact', 'as-text']);
    expect(ids(menu('/modle').items)).toEqual(['model', 'as-text']);
    expect(ids(menu('/settigns dark').items)).toEqual(['settings', 'as-text']);
    expect(ids(menu('/frobnicate it').items)).toEqual(['as-text']);
    expect(menu('/frobnicate')).toMatchObject({ kind: 'unknown', name: 'frobnicate' });
    expect([apart('compact', 'comapct'), apart('abc', 'abc'), apart('', 'ab'), apart('model', 'mode')]).toEqual([1, 0, 2, 1]);
  });

  it('Tab completes: the command and a space, a value in full', () => {
    const models = menu('/mod');
    expect(completed(models, commandNamed(models.items, 'model')!)).toBe('/model ');
    const values = menu('/model f');
    expect(completed(values, values.items[0]!)).toBe('/model fast');
    const sessions = menu('/resume 修');
    expect(completed(sessions, sessions.items[0]!)).toBe('/resume 修复登录超时');
  });
});

describe('the + menu', () => {
  it('pictures and files, the skills when there are some, what is used most, everything', () => {
    expect(ids(plusOf(2, ALL))).toEqual(['attach', 'mention', 'pick-skill', 'aside', 'goal', 'compact', 'all']);
    expect(plusOf(2, ALL)[2]).toMatchObject({ side: '2 个' });
    expect(ids(plusOf(0, { session: false, turns: false }))).toEqual(['attach', 'mention', 'all']);
  });
});

describe('a mark in the input', () => {
  it('becomes the person’s words when sent, in the window’s language', () => {
    expect(chipWords({ kind: 'skill', name: 'release-notes' }, '只整理 0.4.0 以来的')).toBe('使用技能 release-notes：只整理 0.4.0 以来的');
    expect(chipWords({ kind: 'skill', name: 'release-notes' }, '')).toBe('使用技能 release-notes');
    expect(chipWords({ kind: 'remember', name: '' }, '提交说明用英文')).toBe('记住：提交说明用英文');
    expect(chipWords({ kind: 'schedule', name: '' }, '每天 9:00 检查依赖更新')).toBe('添加定时任务：每天 9:00 检查依赖更新');
    expect(chipWords({ kind: 'aside', name: '' }, ' 这个文件做什么 ')).toBe('这个文件做什么');
    setPrefs({ language: 'en' });
    expect(chipWords({ kind: 'skill', name: 'release-notes' }, 'since 0.4.0')).toBe('Use the skill release-notes: since 0.4.0');
    expect(chipWords({ kind: 'remember', name: '' }, 'commits in English')).toBe('Remember: commits in English');
  });
});
