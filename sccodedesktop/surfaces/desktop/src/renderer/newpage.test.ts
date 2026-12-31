/** What a new session's page has of a project: only what there is, and never much. */

import { describe, expect, it } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import { EXAMPLES, kindOf, lastOf } from './newpage.ts';
import { entriesIn } from './projecttree.ts';

const PROJECT = '/work/shop';
const summary = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: PROJECT, title: `会话 ${id}`, updated: '2026-12-22T10:00:00.000Z', running: false, turn: 1, last: { n: 1, by: 'person', state: 'done', at: '2026-12-22T10:00:00.000Z' }, ...more });
const from = (summaries: readonly SessionSummary[]): unknown[] => (({ last, all }) => [last.map((one) => one.id), all])(lastOf({ id: 'new', project: PROJECT, summaries: [summary('new', { title: '' }), ...summaries] }));
const ended = (state: 'failed' | 'lost' | 'stopped'): Partial<SessionSummary> => ({ last: { n: 1, by: 'person', state, at: '2026-12-22T10:00:00.000Z' } });

describe('what a folder holds', () => {
  const kind = (...names: string[]): string => kindOf(entriesIn(names.join('\0')));
  it('nothing, also where a system left a file of its own', () => {
    expect([kind(), kind('.DS_Store'), kind('desktop.ini', 'Thumbs.db')]).toEqual(['empty', 'empty', 'empty']);
  });
  it('a program: by its lists, its usual folders or a source file, on any system', () => {
    expect([kind('package.json'), kind('notes.md', 'src/'), kind('Makefile'), kind('.git/'), kind('main.py'), kind('App.csproj'), kind('index.html')]).toEqual(Array(7).fill('code'));
  });
  it('files under version control are worked on as a program is; nothing there yet is still nothing', () => {
    expect([kindOf(entriesIn('README.md'), true), kindOf([], true)]).toEqual(['code', 'empty']);
  });
  it('other files are not taken for a program', () => {
    expect([kind('报告.docx', '照片/'), kind('data.csv'), kind('README.md'), kind('main.py/')]).toEqual(Array(4).fill('files'));
  });
  it('each kind has two or three examples', () => {
    for (const examples of Object.values(EXAMPLES)) expect([2, 3]).toContain(examples.length);
  });
});

describe('a new session’s page', () => {
  it('three of the project’s sessions, the latest first, those in its copies among them; and how many there are', () => {
    const many = Array.from({ length: 9 }, (_, n) => summary(`s${String(n)}`));
    expect(from([summary('other', { project: '/work/api' }), ...many])).toEqual([['s0', 's1', 's2'], 9]);
    expect(from([summary('copied', { project: '/copies/shop-1', belongs: PROJECT }), many[0]!])).toEqual([['copied', 's0'], 2]);
    expect(from([summary('other', { project: '/work/api' })])).toEqual([[], 0]);
  });

  it('a recent one that did not finish is among them; not one of long ago, nor one the person stopped', () => {
    const many = Array.from({ length: 9 }, (_, n) => summary(`s${String(n)}`));
    const at = (place: number, state: 'failed' | 'lost' | 'stopped'): unknown => from(many.map((one, n) => (n === place ? { ...one, ...ended(state) } : one)))[0];
    expect(at(4, 'failed')).toEqual(['s0', 's1', 's4']);
    expect(at(1, 'lost')).toEqual(['s0', 's1', 's2']);
    expect(at(5, 'failed')).toEqual(['s0', 's1', 's2']);
    expect(at(4, 'stopped')).toEqual(['s0', 's1', 's2']);
  });

  it('what is open or at work is listed too; not what was put away, a schedule’s, one sccode learned in, or what nothing was said in', () => {
    expect(from([summary('working', { running: true }), summary('away', { archived: '2026-12-22T11:00:00.000Z' }), summary('nightly', { titleBy: 'schedule' }), summary('learnt', { titleBy: 'learning' }), summary('silent', { title: '' }), summary('fork', { titleBy: 'fork' })])).toEqual([['working'], 5]);
  });
});
