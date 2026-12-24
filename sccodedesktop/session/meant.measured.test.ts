/**
 * How well earlier sessions are found, measured (`meant.measured.ts`). By words alone on every run: few, none of them
 * wrong. As a model reads them, when a home whose settings name a model is given, which spends tokens (some 130 requests):
 *
 * SCCODE_MEASURE_HOME=<a home with models.json and its keys> npx vitest run session/meant.measured.test.ts
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact } from '@sccode/home/format';
import { homeModels, openHome, openSearch, sessionFolder, type Search } from '@sccode/home/store';
import { connect } from '@sccode/model';

import { earlier, topic } from './earlier.ts';
import { CHANGED, CHANGED_MEANT, MEANT, NOT_MEANT, PAST, type Past } from './meant.measured.ts';
import { candidates, meant } from './meant.ts';
import { connectionOf } from './start.ts';

const PROJECT = '/work/shop';
const AT = { project: PROJECT, session: 'new' };
const made: string[] = [];
const searches: Search[] = [];
afterAll(async () => {
  for (const search of searches) await search.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function kept(past: readonly Past[]): Promise<Search> {
  const root = mkdtempSync(join(tmpdir(), 'sccode-measured-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  for (const { id, day, files, turns } of past) {
    const folder = sessionFolder(home, id);
    mkdirSync(folder.files, { recursive: true });
    const facts: Fact[] = [{ kind: 'session', at: `${day}T08:00:00.000Z`, format: 1, id, project: PROJECT, app: 'test', parent: null, from: null }];
    turns.forEach(([person, agent], k) => {
      const [n, at] = [k + 1, `${day}T08:0${String(k + 1)}:00.000Z`];
      facts.push({ kind: 'turn-start', at, n, after: k, by: 'person' }, { kind: 'said', at, who: 'person', text: person });
      if (k === 0) files.forEach((path, i) => facts.push({ kind: 'result', at, call: `c1.${String(i + 1)}`, ok: true, text: `Edited ${path}.`, changed: [{ path: `${PROJECT}/${path}` }] }));
      facts.push({ kind: 'said', at, who: 'agent', text: agent }, { kind: 'turn-end', at, n, reason: 'done' });
    });
    writeFileSync(folder.records, facts.map(writeLine).join(''));
  }
  const search = openSearch(home, { now: () => new Date('2026-12-23T00:00:00Z') });
  searches.push(search);
  await search.refresh();
  return search;
}

describe('earlier sessions found, measured', () => {
  it('by their words alone: a few of those meant, none for words that mean none', async () => {
    const search = await kept(PAST);
    const first = MEANT.map(({ text, about }) => ({ text, about, found: earlier(search, text, AT)[0]?.session }));
    expect(first.filter(({ found, about }) => found !== undefined && !about.includes(found))).toEqual([]);
    expect(first.filter(({ found }) => found !== undefined).length).toBeGreaterThanOrEqual(16);
    expect(NOT_MEANT.filter(({ text }) => earlier(search, text, AT).length > 0)).toEqual([]);
  });

  it('a model is asked about every one that means something, and given the session meant', async () => {
    const search = await kept(PAST);
    for (const { text, about } of MEANT) {
      expect(topic(text), text).not.toEqual([]);
      expect(candidates(search, text, AT).some(({ session }) => about.includes(session)), text).toBe(true);
    }
    // Of the words that say nothing of what about, most are not worth asking with.
    expect(NOT_MEANT.filter(({ kind, text }) => kind === 'plain' && topic(text).length === 0).length).toBeGreaterThanOrEqual(10);
  });

  const measured = process.env['SCCODE_MEASURE_HOME'];
  it.skipIf(measured === undefined)('as a model reads them', { timeout: 1_800_000 }, async () => {
    const settings = homeModels(openHome(measured!, ''));
    const chosen = settings.models[settings.default]!;
    const { model, window } = connect(connectionOf(settings.default, chosen));
    const spent = { asked: 0, in: 0, cached: 0, out: 0 };
    const over = async (search: Search, texts: readonly string[]): Promise<string[][]> => {
      const got: string[][] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          for (let at = next++; at < texts.length; at = next++) {
            const { found, cost } = await meant(model, search, texts[at]!, AT, AbortSignal.timeout(120_000), window);
            got[at] = found.map((one) => one.session);
            if (cost === undefined) continue;
            spent.asked += 1;
            spent.in += cost.in ?? 0;
            spent.cached += cost.cacheRead ?? 0;
            spent.out += cost.out ?? 0;
          }
        }),
      );
      return got;
    };
    const search = await kept(PAST);
    const found = await over(search, MEANT.map(({ text }) => text));
    const none = await over(search, NOT_MEANT.map(({ text }) => text));
    const later = await over(await kept([...PAST, ...CHANGED]), CHANGED_MEANT.map(({ text }) => text));
    const right = (many: number): number => MEANT.filter(({ about }, at) => found[at]!.slice(0, many).some((one) => about.includes(one))).length;
    const report = {
      first: `${String(right(1))}/${String(MEANT.length)}`,
      inThree: `${String(right(3))}/${String(MEANT.length)}`,
      toldForNone: `${String(none.filter((one) => one.length > 0).length)}/${String(NOT_MEANT.length)}`,
      newestFirst: `${String(CHANGED_MEANT.filter(({ now }, at) => later[at]![0] === now).length)}/${String(CHANGED_MEANT.length)}`,
      spent,
      missed: MEANT.flatMap(({ text, about }, at) => (about.includes(found[at]![0] ?? '') ? [] : [`${text.slice(0, 60)} → ${found[at]!.join(', ') || 'none'} (${about.join(', ')})`])),
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    expect(right(3)).toBeGreaterThanOrEqual(62);
    expect(none.filter((one) => one.length > 0).length).toBeLessThanOrEqual(21);
  });
});
