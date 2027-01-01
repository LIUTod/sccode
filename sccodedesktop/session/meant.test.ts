/** Earlier sessions found by what was meant: what the model is given, how its answer is read, and when it is not asked. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact } from '@sccode/home/format';
import { changeSettings, openHome, openSearch, sessionFolder, type Home, type Search } from '@sccode/home/store';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { lineOf } from './found.ts';
import { candidates, looksByItself, meant, MEANT_ASKED, numbersIn } from './meant.ts';

const made: string[] = [];
const searches: Search[] = [];
afterAll(async () => {
  for (const search of searches) await search.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const PROJECT = '/work/shop';
const AT = { project: PROJECT, session: 'new' };

function wrote(home: Home, id: string, day: string, words: readonly string[], project = PROJECT, files: readonly string[] = []): void {
  const folder = sessionFolder(home, id);
  mkdirSync(folder.files, { recursive: true });
  const facts: Fact[] = [{ kind: 'session', at: `${day}T08:00:00.000Z`, format: 1, id, project, app: 'test', parent: null, from: null }];
  words.forEach((text, k) => {
    const [n, at] = [k + 1, `${day}T08:${String(k + 1).padStart(2, '0')}:00.000Z`];
    facts.push({ kind: 'turn-start', at, n, after: k, by: 'person' }, { kind: 'said', at, who: 'person', text }, { kind: 'result', at, call: `c${String(n)}`, ok: true, text: 'Edited.', changed: files.map((path) => ({ path: `${project}/${path}` })) }, { kind: 'said', at, who: 'agent', text: '好的。' }, { kind: 'turn-end', at, n, reason: 'done' });
  });
  writeFileSync(folder.records, facts.map(writeLine).join(''));
}
async function world(rows: readonly (readonly [string, string, readonly string[], string?, (readonly string[])?])[]): Promise<{ home: Home; search: Search }> {
  const root = mkdtempSync(join(tmpdir(), 'sccode-meant-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  for (const [id, day, words, project, files] of rows) wrote(home, id, day, words, project, files);
  const search = openSearch(home, { now: () => new Date('2026-12-23T00:00:00Z') });
  searches.push(search);
  await search.refresh();
  return { home, search };
}
function answers(given: string | Failure): { model: Model; asked: Request[] } {
  const asked: Request[] = [];
  const answer = typeof given === 'string' ? ({ said: [{ type: 'think', text: 'maybe [7]' }, { type: 'text', text: given }], calls: [], cost: { in: 900, out: 12 }, finish: 'end' } satisfies Answer) : given;
  return { asked, model: { ask: (request) => (asked.push(request), Promise.resolve(answer)) } };
}
const signal = new AbortController().signal;
const ROWS = [
  ['white', '2026-11-04', ['安卓手机登录完是白屏，苹果没事', '加个兜底，别再整个白掉'], PROJECT, ['src/app/start.ts', 'src/app/frame.ts', 'src/app/last.ts']],
  ['day', '2026-09-03', ['以后别随便什么时候都上线，定个规矩', '就周二和周四上午']],
  ['other', '2026-11-05', ['another project'], '/work/other'],
] as const;

describe('what the model is given and what it answers', () => {
  it('the project’s sessions, a line each, the earliest first; the sessions it names, the closest first', async () => {
    const { search } = await world(ROWS);
    const { model, asked } = answers('[2, 1]');
    const { found, cost } = await meant(model, search, '安卓上一登进去就什么都不显示', AT, signal);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.system).toBe(`${MEANT_ASKED}\n\n1 · 2026-09-03 · 以后别随便什么时候都上线，定个规矩 / 就周二和周四上午\n2 · 2026-11-04 · 安卓手机登录完是白屏，苹果没事 / 加个兜底，别再整个白掉 · src/app/start.ts, src/app/frame.ts`);
    expect(asked[0]!.tools).toEqual([]);
    expect(asked[0]!.messages).toMatchObject([{ who: 'person', parts: [{ type: 'text', text: '安卓上一登进去就什么都不显示' }] }]);
    // What was settled in a later turn is in the line, so it is told with it.
    expect(found).toEqual([
      { session: 'white', turn: 1, day: '2026-11-04', who: 'person', text: '安卓手机登录完是白屏，苹果没事 / 加个兜底，别再整个白掉' },
      { session: 'day', turn: 1, day: '2026-09-03', who: 'person', text: '以后别随便什么时候都上线，定个规矩 / 就周二和周四上午' },
    ]);
    expect(cost).toEqual({ in: 900, out: 12 });
  });

  it('of a session named, the turn nearest to the new words, by the words there; the session as a whole where none of its turns is near', async () => {
    const { search } = await world([['ledger', '2026-11-04', ['本月合计把退款也算进去了，改一下', '加一个「导出 CSV」按钮，Excel 打开中文不能乱码', '不要按钮了，页面上放成一个链接就行', '加一个每月预算，超了要标红'], PROJECT, []]]);
    const told = async (text: string) => (await meant(answers('[1]').model, search, text, AT, signal)).found;
    expect(await told('上次导出那个最后是怎么做的')).toEqual([{ session: 'ledger', turn: 2, day: '2026-11-04', who: 'person', text: '加一个「导出 CSV」按钮，Excel 打开中文不能乱码' }]);
    expect(await told('导出报表怎么这么慢，几千条要等半分钟')).toEqual([{ session: 'ledger', turn: 1, day: '2026-11-04', who: 'person', text: '本月合计把退款也算进去了，改一下 / 加一个「导出 CSV」按钮，Excel 打开中文不能乱码 / 不要按钮了，页面上放成一个链接就行 / 加一个每月预算，超了要标红' }]);
  });

  it('nothing found: an empty list, words in its place, numbers that are not there, no answer; what it cost is still told', async () => {
    const { search } = await world(ROWS);
    for (const said of ['[]', 'None of them.', '[0, 9]', '{"sessions":"1"}']) expect((await meant(answers(said).model, search, '登录白屏', AT, signal)).found, said).toEqual([]);
    expect(await meant(answers({ failure: 'other', message: 'overloaded', cost: { in: 5 } }).model, search, '登录白屏', AT, signal)).toEqual({ found: [], cost: { in: 5 } });
    expect(numbersIn('```json\n[3, 3, 1, 2, 4]\n```', 4)).toEqual([2, 0, 1]);
  });

  it('not asked: words any request has, a project without earlier sessions, this session alone', async () => {
    const { search } = await world(ROWS);
    const { model, asked } = answers('[1]');
    for (const text of ['继续', '帮我看一下这个问题', 'Fix this please, and run the tests', '']) expect(await meant(model, search, text, AT, signal)).toEqual({ found: [] });
    expect(await meant(model, search, '登录白屏', { ...AT, project: '/work/new' }, signal)).toEqual({ found: [] });
    expect(await meant(model, search, '登录白屏', { project: '/work/other', session: 'other' }, signal)).toEqual({ found: [] });
    expect(asked).toEqual([]);
  });

  it('more sessions than there is place for: the latest half, those that share its words, then the latest again; in the order they were', async () => {
    const rows = Array.from({ length: 10 }, (_, k) => [`s${String(k)}`, `2026-11-${String(k + 10)}`, [k === 1 ? '退款要审核' : `第 ${String(k)} 件事`]] as const);
    const { search } = await world(rows);
    const given = (most: number): string[] => candidates(search, '退款的审核', AT, most).map((one) => one.session);
    expect(given(10)).toHaveLength(10);
    expect(given(4)).toEqual(['s1', 's7', 's8', 's9']);
    // As many as a quarter of the model's window holds.
    const { model, asked } = answers('[]');
    await meant(model, search, '退款的审核', AT, signal, 4 * 4 * 36);
    expect(asked[0]!.system.split('\n').slice(-4).map((line) => line.slice(0, 14))).toEqual(['1 · 2026-11-11', '2 · 2026-11-17', '3 · 2026-11-18', '4 · 2026-11-19']);
  });

  it('off when the person says so, and when the settings cannot be read', async () => {
    const { home } = await world([]);
    expect(looksByItself(home)).toBe(true);
    changeSettings(home, { memory: { look: false } });
    expect(looksByItself(home)).toBe(false);
    writeFileSync(join(home.root, 'settings.json'), '{ not json');
    expect(looksByItself(home)).toBe(false);
  });

  it('a line is cut at its length, between turns or in one, never inside a character', () => {
    const line = lineOf({ session: 's', at: '', files: [], words: [{ n: 1, text: '𠮷'.repeat(50) }, { n: 2, text: '𠮷'.repeat(50) }] });
    expect(line.length).toBeLessThanOrEqual(110);
    expect(Buffer.from(line).toString()).toBe(line);
    expect(line.endsWith('…')).toBe(true);
  });
});
