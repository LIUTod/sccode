/** What the records say went wrong or came back, from made-up sessions: failed steps, corrections, undos, stops, asks. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Fact } from '@sccode/home/format';
import { addSchedule, keepGrowth, openHome, type Home, type SeedLine } from '@sccode/home/store';

import { accountHand, accountText, friction, newSince } from './friction.ts';
import { pastSession } from './testing.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function room(): Home {
  const root = mkdtempSync(join(tmpdir(), 'sccode-friction-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
}

const NOW = new Date('2026-12-20T12:00:00Z');
const ZONE = 'UTC';
interface Step {
  readonly tool?: string;
  readonly args?: object;
  readonly run?: string;
  readonly ok?: boolean;
  readonly text?: string;
  readonly parent?: string;
  readonly more?: object;
}
interface Turn {
  readonly words?: string;
  readonly steps?: readonly Step[];
  readonly end?: object;
}
let made_ = 0;
/** A session begun at `from`, a turn every ten minutes. */
function session(home: Home, from: string, turns: readonly Turn[], more: { readonly project?: string; readonly by?: string; readonly parent?: { readonly session: string; readonly call: string }; readonly undo?: number } = {}): string {
  const id = `s${String((made_ += 1)).padStart(3, '0')}`;
  const at = (minute: number): string => new Date(Date.parse(from) + minute * 60_000).toISOString();
  const writer = pastSession(home, id, { kind: 'session', at: at(0), format: 1, id, project: more.project ?? '/work/shop', app: 'test', parent: more.parent ?? null, from: null } as Fact);
  turns.forEach(({ words = 'ok', steps = [], end = { reason: 'done' } }, k) => {
    const n = k + 1;
    writer.append({ kind: 'turn-start', at: at(k * 10), n, after: k, by: more.by ?? 'person' } as Fact);
    writer.append({ kind: 'said', at: at(k * 10), who: more.by === 'schedule' ? 'app' : 'person', text: words } as Fact);
    // A script's result comes after those of what it called.
    const later: Fact[] = [];
    steps.forEach(({ tool = 'shell', args, run, ok = false, text = '', parent, more: its = {} }, j) => {
      const call = parent === undefined ? `c${String(n)}.${String(j + 1)}` : `${parent}.1`;
      writer.append({ kind: 'call', at: at(k * 10 + 1), id: call, tool, args: args ?? { command: run }, ...(parent === undefined ? {} : { parent }) } as Fact);
      const result = { kind: 'result', at: at(k * 10 + 1), call, ok, text, ms: 5, ...its } as Fact;
      if (steps.some((one) => one.parent === call)) later.push(result);
      else writer.append(result);
    });
    for (const result of later) writer.append(result);
    writer.append({ kind: 'turn-end', at: at(k * 10 + 5), n, ...end } as Fact);
  });
  if (more.undo !== undefined) writer.append({ kind: 'undo', at: at(turns.length * 10), to: more.undo, by: 'person' } as Fact);
  writer.close();
  return id;
}
const failing = (run: string, text: string): Turn => ({ steps: [{ run, text }] });
const of = (home: Home) => friction(home, NOW, ZONE).map(({ why, words, times, seen }) => ({ why, words, times, seen: seen.map((one) => `${one.session}#${String(one.turn)}`) }));

describe('the same step failing', () => {
  it('in two sessions is told, with the sessions and turns; once, or twice in one, is not', () => {
    const home = room();
    const one = session(home, '2026-12-10T09:00:00Z', [failing('timeout 5 pnpm dev', 'zsh: command not found: timeout\n\n(exit code 127)')]);
    const two = session(home, '2026-12-12T09:00:00Z', [{}, failing('cd web && timeout 20 pnpm dev', 'zsh: command not found: timeout\n\n(exit code 127)')]);
    session(home, '2026-12-12T09:00:00Z', [failing('pnpm db:migrate', 'error: connect ECONNREFUSED 127.0.0.1:5432\n\n(exit code 1)')]);
    session(home, '2026-12-13T09:00:00Z', [failing('make x', 'make: no rule to make target x, stop: error\n\n(exit code 2)'), failing('make x', 'make: no rule to make target x, stop: error\n\n(exit code 2)')]);
    expect(of(home)).toEqual([{ why: 'failed', words: 'cd web && timeout 20 pnpm dev: zsh: command not found: timeout', times: 2, seen: [`${one}#1`, `${two}#2`] }]);
  });

  it('in three turns of one session is told too; numbers and folders do not make another of it', () => {
    const home = room();
    const id = session(home, '2026-12-10T09:00:00Z', [1, 2, 3].map((n) => failing('python3 -I tool.py', `Traceback (most recent call last):\n  File "/tmp/a${String(n)}/tool.py", line ${String(n)}, in <module>\nTimeoutError: no answer from /tmp/a${String(n)}/sock after ${String(n * 10)} s\n\n(exit code 1)`)));
    expect(of(home)).toEqual([{ why: 'failed', words: 'python3 -I tool.py: TimeoutError: no answer from /tmp/a3/sock after 30 s', times: 3, seen: [`${id}#1`, `${id}#2`, `${id}#3`] }]);
  });

  it('what is an answer and no failure is left out: tests and checks that report, a file looked for, what was stopped or refused', () => {
    const home = room();
    const turns: Turn[] = [
      failing('pnpm test', 'Tests  1 failed | 3 passed\nError: boom\n\n(exit code 1)'),
      failing('npx tsc --noEmit', "src/cart.ts(3,4): error TS2339: Property 'a' does not exist.\n\n(exit code 2)"),
      failing('ls dist', 'ls: dist: No such file or directory\n\n(exit code 1)'),
      { steps: [{ tool: 'read', args: { path: 'a.ts' }, text: 'There is no file a.ts.' }] },
      { steps: [{ run: 'sleep 99', text: 'error: stopped', more: { stopped: true } }] },
      { steps: [{ run: 'git push', text: 'Not run. The person said no: error' }] },
      failing('grep -c x a.ts', '0\n\n(exit code 1)'),
    ];
    session(home, '2026-12-10T09:00:00Z', turns);
    session(home, '2026-12-11T09:00:00Z', turns);
    expect(of(home)).toEqual([]);
  });

  it('of a script that calls the library, the call that failed is told and not the script around it', () => {
    const home = room();
    const turn: Turn = {
      steps: [
        { run: "sccode call web.fetch '{}'", text: 'Error: the site refused\n\n(exit code 1)' },
        { tool: 'web.fetch', args: { url: 'https://docs.example/a' }, parent: 'c1.1', text: 'Could not fetch it: error 403.' },
      ],
    };
    session(home, '2026-12-10T09:00:00Z', [turn]);
    session(home, '2026-12-11T09:00:00Z', [turn]);
    expect(of(home).map(({ words }) => words)).toEqual(['web.fetch https://docs.example/a: Could not fetch it: error 403.']);
  });

  it('no key gets into it, neither from the command nor from what it printed', () => {
    const home = room();
    const key = ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2'].join('_');
    for (const day of ['10', '11']) {
      session(home, `2026-12-${day}T09:00:00Z`, [failing(`curl -H "x: ${key}" https://api.example`, 'curl: (6) could not resolve host: error\n\n(exit code 6)'), failing('deploy', `error: ${key} is refused\n\n(exit code 1)`)]);
    }
    const found = friction(home, NOW, ZONE);
    expect(found.map(({ words }) => words)).toEqual(['shell: curl: (6) could not resolve host: error']);
    expect(JSON.stringify(found)).not.toContain(key);
  });

  it('what is older than a month, and what a learning session or its members met, is not in it', () => {
    const home = room();
    const missing = failing('timeout 5 x', 'zsh: command not found: timeout');
    session(home, '2026-10-10T09:00:00Z', [missing]);
    session(home, '2026-12-10T09:00:00Z', [missing]);
    const learning = session(home, '2026-12-11T09:00:00Z', [missing, missing, missing], { by: 'schedule' });
    session(home, '2026-12-11T09:00:00Z', [missing, missing, missing], { parent: { session: learning, call: 'c1.1' } });
    expect(of(home)).toHaveLength(1);
    keepGrowth(home, { kind: 'learning', at: '2026-12-11T09:00:00Z', session: learning, web: false, by: 'app' });
    expect(of(home)).toEqual([]);
  });
});

describe('what the person did about a turn', () => {
  it('a turn stopped, and one gone back from, by what was asked in it; a correction by its note, and not a second time by its stop', () => {
    const home = room();
    const stopped = session(home, '2026-12-10T09:00:00Z', [{ words: 'Rename the cart module', end: { reason: 'stopped', by: 'person' } }, { words: 'something else' }]);
    const undone = session(home, '2026-12-11T09:00:00Z', [{ words: 'one' }, { words: 'Tidy the styles' }, { words: 'and the fonts' }], { undo: 1 });
    const corrected = session(home, '2026-12-12T09:00:00Z', [{ words: 'Publish it', end: { reason: 'stopped', by: 'person' } }, { words: 'No, show me the notes first' }]);
    mkdirSync(home.notes, { recursive: true });
    writeFileSync(join(home.notes, 'person.md'), `- 2026-12-12 · correction · Show the notes before publishing. · said "show me the notes first" · from ${corrected}#2\n`);
    expect(of(home)).toEqual([
      { why: 'corrected', words: 'Show the notes before publishing.', times: 1, seen: [`${corrected}#2`] },
      { why: 'undone', words: 'Tidy the styles', times: 1, seen: [`${undone}#2`] },
      { why: 'stopped', words: 'Rename the cart module', times: 1, seen: [`${stopped}#1`] },
    ]);
  });

  it('the same few words, stopped in several sessions, are one thing with every session; other words that say as little are others, in any script', () => {
    const home = room();
    const stopped = (day: number, words: string, project = '/work/shop'): string => `${session(home, `2026-12-${String(day)}T09:00:00Z`, [{ words, end: { reason: 'stopped', by: 'person' } }], { project })}#1`;
    const go = [stopped(10, '继续'), stopped(12, '继续。'), stopped(14, ' 继续')];
    const [russian, again] = [stopped(11, 'Продолжай'), stopped(13, 'продолжай!')];
    const others = [stopped(11, '好的'), stopped(12, 'go on'), stopped(12, 'Исправь это'), stopped(13, '계속'), stopped(13, '계속 진행해 주세요'), stopped(14, '테스트를 다시 해 주세요'), stopped(13, '👍'), stopped(14, '继续', '/work/api')];
    const found = of(home);
    expect(found.slice(0, 2)).toEqual([
      { why: 'stopped', words: '继续', times: 3, seen: go },
      { why: 'stopped', words: 'продолжай!', times: 2, seen: [russian, again] },
    ]);
    expect(found.slice(2).map(({ times, seen }) => [times, ...seen])).toEqual(expect.arrayContaining(others.map((one) => [1, one])));
    expect(found).toHaveLength(2 + others.length);
    expect(new Set(friction(home, NOW, ZONE).map(({ id }) => id)).size).toBe(found.length);
    // Learnt from since, one more of them is new, and the whole of it is what is told.
    stopped(16, '继续');
    expect(newSince(friction(home, NOW, ZONE), '2026-12-15T00:00:00Z')).toMatchObject([{ words: '继续', times: 4 }]);
  });

  it('a correction given again counts twice', () => {
    const home = room();
    const { a, b } = twice(home);
    expect(of(home)).toEqual([{ why: 'corrected', words: 'Name the files first.', times: 2, seen: [`${a}#1`, `${b}#1`] }]);
    expect(newSince(friction(home, NOW, ZONE), '2026-12-11T00:00:00Z')).toHaveLength(1);
  });
});

/** Said on the tenth, and again on the twelfth; the lines the notes have of it, with more of them beside. */
function twice(home: Home, more: readonly string[] = []): { readonly a: string; readonly b: string; readonly notes: readonly string[] } {
  const a = session(home, '2026-12-10T09:00:00Z', [{ words: 'say the files first' }]);
  const b = session(home, '2026-12-12T09:00:00Z', [{ words: 'again: say the files first' }]);
  const notes = [`- 2026-12-10 · correction · Name the files first. · said "say the files first" · from ${a}#1`, `- 2026-12-12 · correction · Name the files first. · said "again: say the files first" · from ${b}#1`, ...more];
  mkdirSync(home.notes, { recursive: true });
  writeFileSync(join(home.notes, 'person.md'), `${notes.join('\n')}\n`);
  return { a, b, notes };
}

describe('a correction the standing instructions are to change by', () => {
  const DAY = { before: '2026-12-11T00:00:00Z', drafted: '2026-12-13T00:00:00.000Z', during: '2026-12-14T00:00:00Z', over: '2026-12-15T00:00:00.000Z', after: '2026-12-16T00:00:00Z' };
  const tried = (home: Home, given: readonly string[], lines: readonly SeedLine[]): void => keepGrowth(home, { kind: 'trial', at: DAY.drafted, id: 't-1', by: 'program', began: 'again', why: 'w', hash: 'h1', given, lines });
  const over = (home: Home, to: 'kept' | 'back' | 'person'): void => keepGrowth(home, { kind: 'verdict', at: DAY.over, trial: 't-1', to, by: 'ruler', hash: 'h2' });
  const newOnes = (home: Home, since: string): string[] => newSince(friction(home, NOW, ZONE), since).map(({ words }) => words);
  const SAID = 'a change of the standing instructions was drafted from it';

  it.each([undefined, 'kept', 'person'] as const)('is being dealt with while a line that rests on it is tried, and where that stays (%s); what the draft was given beside it is not', (to) => {
    const home = room();
    const c = session(home, '2026-12-12T10:00:00Z', [{ words: 'the prices are in cents' }]);
    const { a, b, notes } = twice(home, [`- 2026-12-12 · correction · Prices are kept in cents. · said "the prices are in cents" · from ${c}#1`]);
    // The line names the first of the two that say the same.
    tried(home, notes, [{ take: '- Say what is done.' }, { put: '- Name the files first.', notes: [0] }]);
    if (to !== undefined) over(home, to);
    expect(newOnes(home, DAY.before)).toEqual(['Prices are kept in cents.']);
    expect(accountText(friction(home, NOW, ZONE)).split('\n')).toEqual([`- corrected by the person 2 times: Name the files first. · /work/shop · ${a}#1, ${b}#1 · ${SAID}`, `- corrected by the person: Prices are kept in cents. · /work/shop · ${c}#1`]);
  });

  it.each([
    ['no answer came', { answered: false as const }],
    ['the draft was refused', {}],
  ])('%s: it is as new as it was, and nothing is said of a change', (_, more) => {
    const home = room();
    const { notes } = twice(home);
    keepGrowth(home, { kind: 'refused', at: DAY.drafted, why: 'nothing in the notes belongs in it', given: notes, tokens: 5, ...more });
    expect(newOnes(home, DAY.before)).toEqual(['Name the files first.']);
    expect(accountText(friction(home, NOW, ZONE))).not.toContain('standing instructions');
  });

  it('is new again from when the change was taken back: what looked at the account meanwhile passed it by', () => {
    const home = room();
    const { notes } = twice(home);
    tried(home, notes, [{ put: '- Name the files first.', notes: [0, 1] }]);
    expect(newOnes(home, '')).toEqual([]);
    over(home, 'back');
    expect(newOnes(home, DAY.during)).toEqual(['Name the files first.']);
    expect(newOnes(home, DAY.after)).toEqual([]);
    expect(accountText(friction(home, NOW, ZONE), { since: DAY.during })).toMatch(new RegExp(`^- new · corrected .* · ${SAID}, and taken back$`));
    // It did not happen anew: what the person wants looked at no more stays away.
    keepGrowth(home, { kind: 'watch-dropped', at: DAY.during, watch: friction(home, NOW, ZONE)[0]!.id });
    expect(friction(home, NOW, ZONE)).toEqual([]);
  });

  it('said once more since the draft was made, it is new', () => {
    const home = room();
    const { notes } = twice(home);
    tried(home, notes, [{ put: '- Name the files first.', notes: [0, 1] }]);
    const c = session(home, '2026-12-14T09:00:00Z', [{ words: 'the files first, as I said' }]);
    writeFileSync(join(home.notes, 'person.md'), `${[...notes, `- 2026-12-14 · correction · Name the files first. · said "the files first, as I said" · from ${c}#1`].join('\n')}\n`);
    expect(newSince(friction(home, NOW, ZONE), DAY.during)).toMatchObject([{ words: 'Name the files first.', times: 3 }]);
  });
});

describe('what is asked for again and again', () => {
  const words = (day: number): string => `Write the release notes for version ${String(day)}`;
  it('on three days, in the words of the last time; not what a schedule does already', () => {
    const home = room();
    const ids = [3, 9, 17].map((day) => session(home, `2026-12-${String(day).padStart(2, '0')}T0${String(day % 9)}:00:00Z`, [{ words: words(1) }]));
    session(home, '2026-12-17T20:00:00Z', [{ words: words(1) }]);
    session(home, '2026-12-01T09:00:00Z', [{ words: '继续' }]);
    session(home, '2026-12-02T09:00:00Z', [{ words: '继续' }]);
    session(home, '2026-12-03T09:00:00Z', [{ words: '继续' }]);
    const found = friction(home, NOW, ZONE);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ why: 'repeated', words: words(1), times: 4, project: '/work/shop' });
    expect(found[0]!.seen.map((one) => one.session)).toEqual(expect.arrayContaining(ids));
    addSchedule(home, { project: '/work/shop', task: words(1), every: { kind: 'day', at: '09:00' }, budget: 1, timeZone: 'UTC' }, NOW);
    expect(friction(home, NOW, ZONE)).toEqual([]);
  });

  it('not what is offered as a schedule, until the person says no to that', () => {
    const home = room();
    const project = home.root;
    for (const day of [3, 9, 17]) session(home, `2026-12-${String(day).padStart(2, '0')}T08:00:00Z`, [{ words: words(1) }], { project });
    const [found] = friction(home, NOW, ZONE);
    keepGrowth(home, { kind: 'offer', at: '2026-12-18T01:00:00Z', id: 'o1', project, task: words(1), every: { kind: 'day', at: '09:00' }, timeZone: 'UTC', budget: 1, seen: found!.seen });
    expect(friction(home, NOW, ZONE)).toEqual([]);
    keepGrowth(home, { kind: 'answer', at: '2026-12-18T02:00:00Z', offer: 'o1', yes: false });
    expect(friction(home, NOW, ZONE)).toEqual([found]);
  });
});

describe('dropped by the person', () => {
  it('stays away until it happens anew, under the same name', () => {
    const home = room();
    const missing = failing('timeout 5 x', 'zsh: command not found: timeout');
    session(home, '2026-12-10T09:00:00Z', [missing]);
    session(home, '2026-12-11T09:00:00Z', [missing]);
    const { id } = friction(home, NOW, ZONE)[0]!;
    keepGrowth(home, { kind: 'watch-dropped', at: '2026-12-12T09:00:00Z', watch: id });
    expect(friction(home, NOW, ZONE)).toEqual([]);
    session(home, '2026-12-13T09:00:00Z', [missing]);
    expect(friction(home, NOW, ZONE)).toMatchObject([{ id, times: 3 }]);
  });
});

describe('the account as it is told', () => {
  it('a line for each thing with where recall finds it, this project\'s first; and says so when there is nothing', async () => {
    const home = room();
    const ctx = { signal: new AbortController().signal, call: 'c1.1', gate: () => undefined, live: () => undefined };
    const hand = accountHand({ home, project: '/work/shop', now: () => NOW, zone: ZONE });
    expect((await hand.run({}, ctx)).text).toBe('In the last 30 days nothing failed again and again, was corrected, undone or stopped, or was asked for on several days.');
    const missing = failing('timeout 5 x', 'zsh: command not found: timeout');
    const one = session(home, '2026-12-10T09:00:00Z', [missing], { project: '/work/api' });
    const two = session(home, '2026-12-11T09:00:00Z', [missing], { project: '/work/api' });
    const stopped = session(home, '2026-12-09T09:00:00Z', [{ words: 'Rename the cart module', end: { reason: 'stopped', by: 'person' } }]);
    expect((await hand.run({}, ctx)).text).toBe(
      [
        'The last 30 days, from the records. With a session and a turn, recall reads the turn.',
        `- stopped by the person: Rename the cart module · /work/shop · ${stopped}#1`,
        `- failed in 2 turns: timeout 5 x: zsh: command not found: timeout · /work/api · ${one}#1, ${two}#1`,
      ].join('\n'),
    );
    expect(accountText(friction(home, NOW, ZONE), { since: '2026-12-10T20:00:00Z' })).toContain(`- new · failed in 2 turns:`);
  });
});
