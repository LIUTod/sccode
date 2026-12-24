/** What a new session's page offers: only what there is, and never much. */

import { describe, expect, it } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import { EXAMPLES, kindOf, offersOf } from './newpage.ts';

const PROJECT = '/work/shop';
const summary = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: PROJECT, title: `会话 ${id}`, updated: '2026-12-22T10:00:00.000Z', running: false, turn: 1, last: { n: 1, by: 'person', state: 'done', at: '2026-12-22T10:00:00.000Z' }, ...more });
const from = (summaries: readonly SessionSummary[], more: Partial<Parameters<typeof offersOf>[0]> = {}) => offersOf({ id: 'new', project: PROJECT, summaries: [summary('new', { title: '' }), ...summaries], tabs: ['new'], kind: 'code', ...more });
const ended = (state: 'failed' | 'lost' | 'stopped'): Partial<SessionSummary> => ({ last: { n: 1, by: 'person', state, at: '2026-12-22T10:00:00.000Z' } });

describe('what a folder holds', () => {
  const kind = (...names: string[]): string => kindOf(names.join('\0'));
  it('nothing, also where a system left a file of its own', () => {
    expect([kind(), kind('.DS_Store'), kind('desktop.ini', 'Thumbs.db')]).toEqual(['empty', 'empty', 'empty']);
  });
  it('a program: by its lists, its usual folders or a source file, on any system', () => {
    expect([kind('package.json'), kind('notes.md', 'src/'), kind('Makefile'), kind('.git/'), kind('main.py'), kind('App.csproj'), kind('index.html')]).toEqual(Array(7).fill('code'));
  });
  it('files under version control are worked on as a program is; nothing there yet is still nothing', () => {
    expect([kindOf('README.md', true), kindOf('', true)]).toEqual(['code', 'empty']);
  });
  it('other files are not taken for a program', () => {
    expect([kind('报告.docx', '照片/'), kind('data.csv'), kind('README.md'), kind('main.py/')]).toEqual(Array(4).fill('files'));
  });
  it('each kind has two or three examples', () => {
    for (const examples of Object.values(EXAMPLES)) expect([2, 3]).toContain(examples.length);
  });
});

describe('a new session’s page', () => {
  it('nothing to say of the project: nothing is offered', () => {
    expect(from([summary('a')], { tabs: ['new', 'a'], git: { branch: 'main', ahead: 0, changed: 0 } })).toEqual([]);
  });

  it('the first session in a project: tasks that fit what the folder holds, three at most; not where it has been worked in', () => {
    const names = (kind: 'empty' | 'code' | 'files', more = {}): unknown => from([summary('elsewhere', { project: '/work/api' })], { kind, ...more }).map((one) => (one.what === 'example' ? one.example.name : one.what));
    expect(names('code')).toEqual(['了解项目', '检查代码', '修复测试']);
    expect(names('empty')).toEqual(['创建网页', '编写脚本', '规划项目']);
    expect(names('files')).toEqual(['了解文件夹', '整理文件']);
    // What git counts comes first, and takes a place.
    expect(names('code', { git: { branch: 'main', ahead: 0, changed: 3 } })).toEqual(['changes', '了解项目', '检查代码']);
    expect(from([summary('a')]).map((one) => one.what)).toEqual(['session']);
  });

  it('what is not committed, as git counts it', () => {
    expect(from([summary('a')], { tabs: ['new', 'a'], git: { branch: 'main', ahead: 0, changed: 3 } })).toEqual([{ what: 'changes', changed: 3 }]);
  });

  it('one session of this project: the last one, or a recent one that did not finish', () => {
    const summaries = [summary('a'), summary('b'), summary('c', ended('failed')), summary('other', { project: '/work/api', ...ended('failed') })];
    expect(from(summaries.slice(0, 2))).toEqual([{ what: 'session', summary: summaries[0], unfinished: false }]);
    expect(from(summaries)).toEqual([{ what: 'session', summary: summaries[2], unfinished: true }]);
    // Stopped by the person is as they left it.
    expect(from([summary('a'), summary('b', ended('stopped'))])).toMatchObject([{ summary: { id: 'a' }, unfinished: false }]);
  });

  it('not one that is open, at work, put away, a schedule’s, or that nothing was said in; nor a failure many sessions ago', () => {
    const none = [summary('open'), summary('working', { running: true }), summary('away', { archived: '2026-12-22T11:00:00.000Z' }), summary('nightly', { titleBy: 'schedule' }), summary('silent', { title: '' }), summary('fork', { titleBy: 'fork' })];
    expect(from(none, { tabs: ['new', 'open'] })).toEqual([]);
    const many = Array.from({ length: 9 }, (_, n) => summary(`s${String(n)}`));
    expect(from([...many, summary('long-ago', ended('lost'))])).toMatchObject([{ summary: { id: 's0' } }]);
  });
});
