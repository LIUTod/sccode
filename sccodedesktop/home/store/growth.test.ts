/** How it grew, as the home keeps it: the log, and what it says by now. */

import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { growthOf, growthNow, keepGrowth, readGrowth, type GrowthLine } from './growth.ts';
import { openHome } from './home.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-growth-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
}
const count = { turns: 20, bad: 0, undone: 0, stopped: 0, corrected: 0 };
const trial = (id: string, day: number, hash = `new-${id}`): GrowthLine => ({ kind: 'trial', at: `2026-12-${String(day).padStart(2, '0')}T09:00:00.000Z`, id, by: 'program', began: 'gathered', why: 'w', hash });
const verdict = (id: string, day: number, to: 'kept' | 'back' | 'person', hash: string): GrowthLine => ({ kind: 'verdict', at: `2026-12-${String(day).padStart(2, '0')}T09:00:00.000Z`, trial: id, to, by: to === 'person' ? 'person' : 'ruler', hash, before: count, after: count });

describe('the log', () => {
  it('a line for each thing, appended; what it does not know and what is broken is passed over', () => {
    const home = setup();
    expect(readGrowth(home)).toEqual([]);
    keepGrowth(home, trial('t-1', 1));
    appendFileSync(join(home.root, 'growth.jsonl'), '{"kind":"later-version","at":"2027-01-01T00:00:00.000Z"}\n{"kind":"tri\n');
    keepGrowth(home, { kind: 'paused', at: '2026-12-02T09:00:00.000Z' });
    expect(readGrowth(home).map((line) => line.kind)).toEqual(['trial', 'paused']);
    expect(readFileSync(join(home.root, 'growth.jsonl'), 'utf8').split('\n')).toHaveLength(5);
  });

  it('a line cut off by a crash does not take the next one with it', () => {
    const home = setup();
    appendFileSync(join(home.root, 'growth.jsonl'), '{"kind":"pau');
    keepGrowth(home, { kind: 'going', at: '2026-12-02T09:00:00.000Z' });
    expect(readGrowth(home).map((line) => line.kind)).toEqual(['going']);
  });
});

describe('what it says by now', () => {
  it('nothing yet: drafting goes on, nothing settled', () => {
    expect(growthOf([])).toEqual({ drafting: 'going', back: 0, settled: '', aside: new Map(), held: new Set() });
    expect(growthNow(setup())).toMatchObject({ drafting: 'going' });
  });

  it('two trials in a row taken back: stopped, until the person sets it going', () => {
    const one = [trial('t-1', 1), verdict('t-1', 2, 'back', 'old')];
    expect(growthOf(one)).toMatchObject({ drafting: 'going', back: 1, seed: 'old', settled: '' });
    const two = [...one, trial('t-2', 3), verdict('t-2', 4, 'back', 'old')];
    expect(growthOf(two)).toMatchObject({ drafting: 'stopped', since: '2026-12-04T09:00:00.000Z', back: 2 });
    expect(growthOf([...two, { kind: 'going', at: '2026-12-05T09:00:00.000Z' }])).toMatchObject({ drafting: 'going', back: 0 });
  });

  it('one kept in between, or the person editing the seed: counted from the start again', () => {
    const back = [trial('t-1', 1), verdict('t-1', 2, 'back', 'old')];
    const kept = [...back, trial('t-2', 3), verdict('t-2', 4, 'kept', 'new-t-2'), trial('t-3', 5), verdict('t-3', 6, 'back', 'new-t-2')];
    // Kept: the seed last changed for good when that trial began.
    expect(growthOf(kept)).toMatchObject({ drafting: 'going', back: 1, settled: '2026-12-03T09:00:00.000Z', seed: 'new-t-2' });
    const edited: GrowthLine[] = [...back, { kind: 'seed', at: '2026-12-03T09:00:00.000Z', by: 'person', hash: 'mine', changed: '2026-12-03T08:59:00.000Z' }];
    expect(growthOf(edited)).toMatchObject({ drafting: 'going', back: 0, settled: '2026-12-03T08:59:00.000Z', seed: 'mine' });
  });

  it('stopped, the person editing the seed does not set it going: that is theirs to say', () => {
    const stopped = [trial('t-1', 1), verdict('t-1', 2, 'back', 'old'), trial('t-2', 3), verdict('t-2', 4, 'back', 'old')];
    const edited = growthOf([...stopped, { kind: 'seed', at: '2026-12-05T09:00:00.000Z', by: 'person', hash: 'mine', changed: '2026-12-05T09:00:00.000Z' }]);
    expect(edited).toMatchObject({ drafting: 'stopped', back: 0 });
  });

  it('paused by the person, whatever else happens, until they set it going', () => {
    const paused = [{ kind: 'paused', at: '2026-12-01T09:00:00.000Z' } as const, trial('t-1', 2), verdict('t-1', 3, 'kept', 'new-t-1')];
    expect(growthOf(paused)).toMatchObject({ drafting: 'paused', since: '2026-12-01T09:00:00.000Z' });
  });

  it('the skills set aside, and put back', () => {
    const aside: GrowthLine = { kind: 'aside', at: '2026-12-01T09:00:00.000Z', id: 'a-1', skill: 'notes', used: count, others: count };
    expect([...growthOf([aside]).aside.keys()]).toEqual(['notes']);
    expect(growthOf([aside, { kind: 'put-back', at: '2026-12-02T09:00:00.000Z', skill: 'notes' }]).aside.size).toBe(0);
  });
});
