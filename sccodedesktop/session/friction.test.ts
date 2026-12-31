/** What the records say went wrong or came back, from made-up sessions: failed steps, corrections, undos, stops, asks. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Fact } from '@sccode/home/format';
import { addSchedule, keepGrowth, openHome, type Home } from '@sccode/home/store';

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

  it('a correction given again counts twice, and one of these made a rule already is said to be', () => {
    const home = room();
    const a = session(home, '2026-12-10T09:00:00Z', [{ words: 'say the files first' }]);
    const b = session(home, '2026-12-12T09:00:00Z', [{ words: 'again: say the files first' }]);
    mkdirSync(home.notes, { recursive: true });
    const lines = [`- 2026-12-10 · correction · Name the files first. · said "say the files first" · from ${a}#1`, `- 2026-12-12 · correction · Name the files first. · said "again: say the files first" · from ${b}#1`];
    writeFileSync(join(home.notes, 'person.md'), `${lines.join('\n')}\n`);
    expect(of(home)).toEqual([{ why: 'corrected', words: 'Name the files first.', times: 2, seen: [`${a}#1`, `${b}#1`] }]);
    expect(newSince(friction(home, NOW, ZONE), '2026-12-11T00:00:00Z')).toHaveLength(1);
    keepGrowth(home, { kind: 'refused', at: '2026-12-12T10:00:00Z', why: 'w', given: lines, tokens: 5 });
    // A draft of the standing instructions had it: nothing in it is new for whoever learns.
    expect(friction(home, NOW, ZONE)[0]!.drafted).toBe(true);
    expect(newSince(friction(home, NOW, ZONE), '2026-12-11T00:00:00Z')).toEqual([]);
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
