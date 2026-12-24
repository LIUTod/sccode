/** What the line over the input says of another session at work in the same project. */

import { describe, expect, it } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import { alongside, alongsideWords } from './alongside.ts';
import type { Doings } from './benchrows.ts';

const one = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title: `the ${id}`, updated: '', running: true, turn: 1, ...more });
const doing = (files: Readonly<Record<string, readonly string[]>>): Doings => Object.fromEntries(Object.entries(files).map(([id, changed]) => [id, { files: changed }]));
const from = { session: 'me', project: '/w/shop', mine: ['/w/shop/src/a.ts', '/w/shop/b.ts'], waiting: new Set<string>() };
const says = (summaries: readonly SessionSummary[], doings: Doings = {}, more: Partial<Parameters<typeof alongside>[0]> = {}): string | undefined => {
  const found = alongside({ ...from, summaries, doing: doings, ...more });
  return found === undefined ? undefined : alongsideWords(found);
};

describe('another session at work in this project', () => {
  it('is said while it runs; not one of another project, one at rest, or this one', () => {
    expect(says([one('me'), one('other', { project: '/w/api' }), one('done', { running: false })])).toBeUndefined();
    expect(says([one('me'), one('api')])).toBe('「the api」正在此项目中运行');
    expect(says([one('api', { title: '' })])).toBe('「新会话」正在此项目中运行');
  });
  it('held on the person, it changes nothing: its tab and the workbench say so, not this line', () => {
    expect(says([one('api')], {}, { waiting: new Set(['api']) })).toBeUndefined();
    expect(says([one('api')], doing({ api: ['/w/shop/other.ts'] }), { waiting: new Set(['api']) })).toBeUndefined();
  });
  it('held, with a file both have changed: that is said', () => {
    expect(says([one('api')], doing({ api: ['/w/shop/b.ts'] }), { waiting: new Set(['api']) })).toBe('「the api」在此项目中等待处理，两个会话都修改过 b.ts');
  });
  it('a member does not hear of the session it works for', () => {
    expect(says([one('lead')], {}, { lead: 'lead' })).toBeUndefined();
  });
  it('names the file both have changed, and counts the rest', () => {
    expect(says([one('api')], doing({ api: ['/w/shop/src/a.ts', '/w/shop/other.ts'] }))).toBe('「the api」正在此项目中运行，两个会话都修改过 src/a.ts');
    expect(says([one('api')], doing({ api: ['/w/shop/b.ts', '/w/shop/src/a.ts'] }))).toBe('「the api」正在此项目中运行，两个会话都修改过 b.ts 等 2 个文件');
    expect(says([one('api')], doing({ api: ['/w/shop/other.ts'] }))).toBe('「the api」正在此项目中运行');
  });
  it('of several, the one that changed the same file is named; the others are counted', () => {
    const found = alongside({ ...from, summaries: [one('api'), one('docs'), one('ui')], doing: doing({ docs: ['/w/shop/b.ts'] }) })!;
    expect(found.session).toBe('docs');
    expect(alongsideWords(found)).toBe('「the docs」正在此项目中运行，两个会话都修改过 b.ts；另有 2 个会话在运行');
    // One held on the person does not run: it is not counted as if it did.
    expect(says([one('api'), one('docs')], {}, { waiting: new Set(['docs']) })).toBe('「the api」正在此项目中运行');
    expect(says([one('docs'), one('api')], {}, { waiting: new Set(['docs']) })).toBe('「the api」正在此项目中运行');
  });
  it('a long title is cut, not the file named after it', () => {
    expect(says([one('api', { title: '把列表改为分页读取，同时导出全部数据并写一份说明' })], doing({ api: ['/w/shop/b.ts'] }))).toBe('「把列表改为分页读取，同时导出全部数据并写一…」正在此项目中运行，两个会话都修改过 b.ts');
  });
});
