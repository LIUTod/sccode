/** What ended in the background, read back from what the model was told of it. */

import { describe, expect, it } from 'vitest';

import type { CallView, Item, TurnView } from '@sccode/session/transcript';

import { chaptersOf, stretchesOf, type Part } from './course.ts';
import { endedIn, failedOf, togetherIn, type EndedNews } from './endednews.ts';
import { newsAt, wokenBy, workOf } from './stretches.ts';

const read = (text: string): EndedNews => endedIn(text, 7) as EndedNews;
const BUILT = 'Background job c1.1 ended with exit code 0 after 187 s: NODE_ENV=production pnpm run build > /tmp/b.log 2>&1\nIts output (9 bytes) is in /home/ann/c1.1.txt.\nIt ended with:\nall done';

describe('what ended in the background', () => {
  it('a command: known by what it does, with how long it took and the last it printed', () => {
    expect(read(BUILT)).toMatchObject({ key: 'ended7', kind: 'job', id: 'c1.1', name: 'pnpm run build', how: 'done', ms: 187_000, words: 'all done', whole: true });
    expect(read(BUILT).command).toBe('NODE_ENV=production pnpm run build > /tmp/b.log 2>&1');
  });

  it('how it ended, in each way it is told', () => {
    const how = (state: string, more = ''): unknown[] => {
      const { how: its, code, late } = read(`Background job c2.1 ${state}: npm test${more}`);
      return [its, ...(code === undefined ? [] : [code]), ...(late === undefined ? [] : ['late'])];
    };
    expect(how('ended with exit code 1 after 3 s')).toEqual(['failed', 1]);
    expect(how('was ended by SIGKILL after 3 s')).toEqual(['failed']);
    expect(how('could not run (spawn: no such file (ENOENT)) after 0 s')).toEqual(['failed']);
    expect(how('was stopped (it ran past its time) after 600 s')).toEqual(['failed', 'late']);
    expect(how('ended after 4 s: the interpreter is gone')).toEqual(['failed']);
    expect(how('was stopped (by the person) after 9 s')).toEqual(['stopped']);
    expect(how('ended when sccode stopped')).toEqual(['lost']);
    expect(how('was running when sccode stopped; whether it still runs is not known')).toEqual(['unknown']);
    expect(how('(left running by a command that had exited) ended after 9 s', '\nWhat it printed was not collected.')).toEqual(['done']);
    expect(how('(left running by a command that had exited) was stopped (by the person) after 9 s')).toEqual(['stopped']);
    for (const state of ['could not run (spawn: no such file (ENOENT)) after 0 s', 'ended after 4 s: the interpreter is gone']) expect(read(`Background job c2.1 ${state}: npm test`).command).toBe('npm test');
  });

  it('what the model ended itself has no row: the step that did says so', () => {
    expect(endedIn('Background job c2.1 was stopped (by you) after 9 s: npm run dev', 1)).toBe('quiet');
  });

  it('of much that it printed the whole is a file, and what is told is the end of it', () => {
    expect(read(`Background job c1.1 ended with exit code 0 after 2 s: npm test\nIts output (90000 bytes) is in /x.\nIt ended with:\nlast\nSomething it started is still running: jobs.list shows it, jobs.stop ends it.`)).toMatchObject({ words: 'last', whole: false });
    expect(read('Background job c1.1 ended with exit code 0 after 2 s: npm test\nIts output (0 bytes) is in /x. It printed nothing.')).toMatchObject({ words: '', whole: true });
  });

  it('a member: its name, its steps and its answer; a line of that answer is no news of its own', () => {
    expect(read('Member api docs: done, 1,207 steps. It took 3 min. It edited a.md.\n\nAll checked.\nBackground job c1.1 ended with exit code 1 after 3 s: npm test')).toMatchObject({ kind: 'member', name: 'api docs', how: 'done', steps: 1207 });
    expect(read('Member web: failed (rate limited, 2 tries), 1 step.')).toMatchObject({ how: 'failed', steps: 1, words: '' });
    expect(endedIn('Budget: 40,000 of 200,000 tokens left.', 1)).toBeUndefined();
    expect(endedIn('About it: Background job c1.1 ended with exit code 1 after 3 s: npm test', 1)).toBeUndefined();
  });

  it('those told together are a line for each kind, with how many failed', () => {
    const news = [read(BUILT), read('Background job c2.1 ended with exit code 2 after 3 s: npm test'), read('Member web: done, 4 steps.')];
    expect(togetherIn(news).map((some) => [some[0]!.kind, some.length, failedOf(some)])).toEqual([['job', 2, 1], ['member', 1, 0]]);
  });
});

const call = (id: string): CallView => ({ id, tool: 'shell', args: {}, nested: [], result: { ok: true } });
const work = (line: number, ...calls: CallView[]): Item => ({ kind: 'work', calls, line });
const said = (who: 'app' | 'agent' | 'person', text: string, line: number): Item => ({ kind: 'words', who, parts: [{ type: 'text', text }], line });

describe('where it stands in its turn', () => {
  it('first in it, it is over the line of the turn; told later, before the step it was told before', () => {
    const items = [said('person', 'And now?', 1), said('app', BUILT, 2), work(3, call('a')), said('app', BUILT, 4), work(5, call('b')), said('app', BUILT, 6)];
    expect([newsAt(items, 0), newsAt(items, 1)?.first, newsAt(items, 3)?.first]).toEqual([undefined, true, false]);
    const { calls, news } = workOf(items, items.map((_, n) => `k${String(n)}`));
    expect(calls.map(({ id }) => id)).toEqual(['a', 'b']);
    expect([...news].map(([before, some]) => [before, some.map(({ key }) => key)])).toEqual([['b', ['ended4']], ['', ['ended6']]]);
  });

  it('in the chapters of a turn that is over it keeps its place, and is no step', () => {
    const steps = (key: string, ...calls: CallView[]): Part<string> => ({ kind: 'steps', key, calls, thoughts: new Map() });
    const news = (line: number): Part<string> => ({ kind: 'news', key: `n${String(line)}`, news: [endedIn(BUILT, line) as EndedNews] });
    const words: Part<string> = { kind: 'words', key: 'w', text: 'said', body: 'row', at: new Date(0).toISOString() };
    const placed = chaptersOf([steps('s1', call('a')), news(4), steps('s2', call('b')), words, news(8)]).map((chapter) =>
      stretchesOf(chapter).map(({ calls, news: its }) => [...calls.map(({ id }) => id), ...[...its].map(([before, some]) => `${some[0]!.key}<${before}`)].join(' ')),
    );
    expect(placed).toEqual([['a b ended4<b'], ['ended8<']]);
  });

  it('a turn it began goes on with the one before; one the person began does not', () => {
    const turn = (by: TurnView['by'], ...items: Item[]): Pick<TurnView, 'by' | 'items'> => ({ by, items });
    expect(wokenBy(turn('app', said('app', BUILT, 1)))).toBe(true);
    expect(wokenBy(turn('person', said('app', BUILT, 1)))).toBe(false);
    expect(wokenBy(turn('app', said('app', 'The goal the person set: Ship it.\nTurn 2 of it.', 1)))).toBe(false);
  });
});
