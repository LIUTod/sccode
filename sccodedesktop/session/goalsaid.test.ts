/** What the person says of a goal, and what they set, while a turn runs holds from that moment on, also where sccode stops before the turn has ended. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder } from '@sccode/home/store';
import type { Answer } from '@sccode/kernel';

import { NO_STEP, type Goal, type NextGoal } from './goal.ts';
import { openHost, type Host } from './host.ts';
import type { Request } from './protocol.ts';
import { asCrashed, LONG_MS, posixShell, until as came } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const NOT_TAKEN_UP = 'sccode was closed, and it was not taken up again';
const said = (text: string): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' });
const until = async (done: () => boolean): Promise<void> => expect(await came(done)).toBe(true);
const pause = (ms: number): Promise<void> => new Promise((wait) => setTimeout(wait, ms));

/** sccode on this home, with a model answered for by hand. `deaf`: it does not notice that it is stopped. */
function running(home: string, deaf: boolean) {
  /** The models asked, by name and how hard they think, in order. */
  const asked: string[] = [];
  let question: number | undefined;
  let answer: ((one: Answer) => void) | undefined;
  const ask = (model: string, signal: AbortSignal): Promise<Answer> =>
    new Promise((done) => {
      asked.push(model);
      const its = (one: Answer): void => {
        if (answer === mine) answer = undefined;
        done(one);
      };
      const mine = its;
      answer = mine;
      if (!deaf) signal.addEventListener('abort', () => its({ ...said(''), finish: 'stopped' }), { once: true });
    });
  const host = openHost(
    { home, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, connect: (name, { thinking }) => ({ model: { ask: (_request, signal) => ask([name, ...(thinking === undefined ? [] : [thinking])].join(' '), signal) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 },
    (notice) => {
      if (notice.notice === 'question') question = notice.question;
    },
  );
  hosts.push(host);
  return { host, home, models: asked, asked: () => asked.length, waits: () => answer !== undefined, answer: (one = said('Yes.')) => answer?.(one), question: () => question };
}

/** A session with nothing said in it yet, and what is done with it from here on: by whichever sccode has it. */
async function begun(deaf = false) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-goalsaid-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  mkdirSync(join(root, 'beside'));
  let at = running(join(root, 'home-0'), deaf);
  let homes = 1;
  const ask = async (request: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const answer = (await at.host.handle({ id: 1, ...request } as unknown as Request)) as unknown as Record<string, unknown>;
    expect(answer).toMatchObject({ ok: true });
    return answer;
  };
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' }, other: { protocol: 'anthropic', model: 'o' } } } });
  const session = (await ask({ kind: 'open', project }))['session'] as string;
  const folder = () => sessionFolder(at.host.home, session);
  const lines = (): readonly Line[] => readRecord(folder()).lines;
  const again = async (home: string, gone: Promise<void>): Promise<readonly string[]> => {
    at.answer();
    await gone;
    at = running(home, false);
    return at.host.carryOn();
  };
  return {
    session,
    ask: (request: Record<string, unknown>) => ask({ session, ...request }),
    /** Refused where a crash is behind it (what the files were is not among what is copied), the goal is held all the same. */
    takeBack: async () => void (await at.host.handle({ id: 1, kind: 'undo', session, to: 0 })),
    asked: () => at.asked(),
    waits: () => at.waits(),
    answer: (one?: Answer) => at.answer(one),
    models: () => at.models,
    question: () => at.question(),
    beside: join(root, 'beside'),
    file: () => join(folder().dir, 'next-goal.json'),
    lines,
    sets: (): readonly Goal[] => lines().flatMap((line) => (line.kind === 'set' && line.what === 'goal' ? [line.to as Goal] : [])),
    turns: () => lines().filter((line) => line.kind === 'turn-start').length,
    /** sccode closed and opened again; gives what it took up. */
    close: () => again(at.home, at.host.close()),
    /** The same, from what is on the disk at this moment, as a crash leaves it. */
    crash: () => {
      const home = join(root, `home-${String((homes += 1))}`);
      asCrashed(at.home, home);
      rmSync(sessionFolder(openHome(home, ''), session).lock, { recursive: true, force: true });
      return again(home, at.host.close());
    },
    /** The goal as the person sees it, opening the session; and whether a turn runs. */
    seen: async () => {
      const opened = (await ask({ kind: 'open', session })) as { readonly goalNext?: NextGoal; readonly running: boolean; readonly mode: string };
      return { goal: (await ask({ kind: 'goal', session }))['goal'] as Goal | null, next: opened.goalNext, running: opened.running, mode: opened.mode };
    },
  };
}

const goal = (text: string, more: object = {}): object => ({ kind: 'goal', set: { text, budget: { turns: 50 }, ...more } });
const [PAUSE, GO_ON, END] = ['paused', 'active', 'ended'].map((state) => ({ kind: 'goal', state }));

describe('said of a goal in a turn sccode stops in', () => {
  /** A goal at work in its first turn, what the person then says, and sccode gone and there again. */
  const after = async (...words: readonly object[]) => {
    const its = await begun(true);
    await its.ask({ ...goal('First.') });
    await until(its.waits);
    for (const one of words) await its.ask({ ...one });
    const carried = await its.crash();
    await pause(100);
    return { ...its, carried };
  };

  it('ended: it is over, and nothing more of it is done', async () => {
    const its = await after(END!);
    expect([its.carried, its.asked(), its.turns()]).toEqual([[], 0, 1]);
    // The record has it, though no one opened the session.
    expect(its.sets().at(-1)).toMatchObject({ text: 'First.', state: 'ended' });
    expect(await its.seen()).toMatchObject({ goal: { state: 'ended' }, running: false });
  });

  it('paused: it stands still, by the person\'s word, until they have it go on', async () => {
    const its = await after(PAUSE!);
    expect([its.carried, its.asked(), its.turns()]).toEqual([[], 0, 1]);
    expect(its.lines().findLast((line) => line.kind === 'set' && line.what === 'goal')).toMatchObject({ by: 'person', to: { state: 'paused' } });
    const { goal: there } = await its.seen();
    expect(there).toMatchObject({ text: 'First.', state: 'paused' });
    expect(there).not.toHaveProperty('why');
    await its.ask({ ...GO_ON! });
    await until(its.waits);
  });

  it('stopped, and sccode gone before the turn has ended: it stands still', async () => {
    const its = await after({ kind: 'stop' });
    expect([its.carried, its.asked(), its.turns()]).toEqual([[], 0, 1]);
    expect(await its.seen()).toMatchObject({ goal: { text: 'First.', state: 'paused', why: 'the person stopped it' }, running: false });
  });

  it('paused, another set to follow, and ended: neither goes on', async () => {
    const its = await after(PAUSE!, goal('Second.'), END!);
    expect([its.carried, its.asked(), its.turns()]).toEqual([[], 0, 1]);
    const seen = await its.seen();
    expect([seen.next, seen.goal]).toMatchObject([undefined, { text: 'First.', state: 'ended' }]);
  });

  it('ended, and another set: the other begins, and the turn of the first is not gone on with', async () => {
    const its = await after(END!, goal('Second.'));
    expect(its.carried).toEqual([its.session]);
    await until(its.waits);
    // The home was taken elsewhere for this, which is told as well.
    const told = its.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text?.startsWith('The goal') === true ? [line.text.split('\n')[0]] : []));
    expect(told).toEqual(['The goal the person set: First.', 'The goal the person set: Second.']);
  });

  it('another set in its place, and paused: the other stands still, and the turn is not gone on with', async () => {
    const its = await after(goal('Second.'), PAUSE!);
    expect([its.carried, its.asked(), its.turns()]).toEqual([[], 0, 1]);
    expect(its.sets().at(-1)).toMatchObject({ text: 'Second.', state: 'paused' });
    expect(its.sets().at(-1)).not.toHaveProperty('why');
  });

  it('paused and set going again: it goes on', async () => {
    const its = await after(PAUSE!, GO_ON!);
    expect(its.carried).toEqual([its.session]);
    await until(its.waits);
    expect(await its.seen()).toMatchObject({ goal: { text: 'First.', state: 'active' }, running: true });
  });

  it('let work without being asked, and paused: the person is asked again as they set it', async () => {
    const its = await begun();
    await its.ask({ kind: 'mode', mode: 'careful' });
    await its.ask({ ...goal('First.', { auto: true }) });
    await until(its.waits);
    await its.ask({ ...PAUSE! });
    await its.crash();
    expect(await its.seen()).toMatchObject({ mode: 'careful', goal: { state: 'paused' } });
  });

  it('left in its file by a crash just after the record had it: it is not said twice', async () => {
    const its = await begun();
    await its.ask({ kind: 'send', text: 'Look around.' });
    await until(its.waits);
    await its.ask({ ...goal('Second.') });
    const kept = readFileSync(its.file(), 'utf8');
    its.answer();
    await until(() => its.asked() >= 2);
    expect(existsSync(its.file())).toBe(false);
    writeFileSync(its.file(), kept);
    expect(await its.crash()).toEqual([its.session]);
    await until(its.waits);
    expect(its.sets()).toHaveLength(1);
    expect((await its.seen()).next).toBeUndefined();
  });

  it('a part of its budget at 0, from the window or in the file of one that is to follow: no limit', async () => {
    const its = await begun(true);
    await its.ask({ ...goal('First.', { budget: { turns: 0, tokens: 0, minutes: 0 } }) });
    await until(its.waits);
    expect((await its.seen()).goal).toMatchObject({ text: 'First.', state: 'active', budget: {} });
    await its.ask({ ...goal('Second.') });
    writeFileSync(its.file(), JSON.stringify({ ...(JSON.parse(readFileSync(its.file(), 'utf8')) as object), budget: { turns: 0, tokens: 7, minutes: 0 } }));
    expect(await its.crash()).toEqual([its.session]);
    expect((await its.seen()).next).toEqual({ text: 'Second.', budget: { tokens: 7 }, auto: false });
  });

  it('in any order, and sccode stopping at any moment: how it stands is what was said last', { timeout: 6 * LONG_MS }, async () => {
    // The same order each time this runs.
    let seed = 20;
    const pick = <T>(all: readonly T[]): T => all[Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * all.length)]!;
    const its = await begun();
    /** The last the person said of a goal. */
    let last: { readonly text: string; readonly state: Goal['state'] } | undefined;
    const done: string[] = [];
    for (let n = 1; n <= 60; n += 1) {
      const act = pick(['set', 'pause', 'go on', 'end', 'stop', 'take back', 'close', 'crash', 'crash', ...(its.waits() ? ['answer', 'answer'] : ['send'])]);
      done.push(`${act}${its.waits() ? '*' : ''}`);
      if (act === 'set') {
        last = { text: `Goal ${String(n)}.`, state: 'active' };
        await its.ask({ ...goal(last.text) });
      } else if (act === 'pause' || act === 'go on' || act === 'end') {
        const state = act === 'pause' ? 'paused' : act === 'end' ? 'ended' : 'active';
        // One that has ended is not there to be paused, or set going.
        if (last === undefined || (last.state === 'ended' && state !== 'ended')) continue;
        last = { ...last, state };
        await its.ask({ kind: 'goal', state });
      } else if (act === 'stop' || act === 'take back') {
        if (last?.state === 'active') last = { ...last, state: 'paused' };
        await (act === 'stop' ? its.ask({ kind: 'stop' }) : its.takeBack());
      } else if (act === 'send') await its.ask({ kind: 'send', text: 'Look around.' });
      else if (act === 'answer') its.answer();
      const carried = act === 'crash' ? await its.crash() : act === 'close' ? await its.close() : undefined;
      if (carried === undefined) await pause(pick([0, 15, 40]));
      if (carried !== undefined && last?.state === 'active' && carried.length > 0) await until(its.waits);
      const { goal: there, next, running: runs } = await its.seen();
      const now = next === undefined ? there : { text: next.text, state: next.held === true ? 'paused' : 'active' };
      // A turn of the person's own is theirs to go on with: the goal waits with it, and says so.
      if (carried?.length === 0 && last?.state === 'active' && there?.why === NOT_TAKEN_UP) last = { ...last, state: 'paused' };
      // Nor does it go on by itself after some turns without a step: how many there were in a row is a matter of how fast this runs.
      if (last?.state === 'active' && there?.why === NO_STEP) last = { ...last, state: 'paused' };
      const where = done.join(', ');
      if (last === undefined || last.state === 'ended') expect([undefined, null, 'ended'], where).toContain(now?.state ?? null);
      else expect({ text: now?.text, state: now?.state, where }).toEqual({ ...last, where });
      if (carried !== undefined && last?.state !== 'active') expect([carried, runs, where]).toEqual([[], false, where]);
    }
    expect(check(its.lines()).broken).toEqual([]);
  });
});

describe('set in a turn sccode stops in', () => {
  type Its = Awaited<ReturnType<typeof begun>>;
  /** What is set first, a goal at work in its first turn, what is set in that, and sccode gone and there again: it goes on with the goal. */
  const after = async (first: (its: Its) => Promise<unknown>, set: (its: Its) => Promise<unknown>): Promise<Its> => {
    const its = await begun(true);
    await first(its);
    await its.ask({ ...goal('First.') });
    await until(its.waits);
    await set(its);
    expect(await its.crash()).toEqual([its.session]);
    await until(its.waits);
    expect(check(its.lines()).broken).toEqual([]);
    return its;
  };
  const nothing = async (): Promise<void> => {};

  it.each([
    ['narrower', 'ask', ['read-only']],
    ['wider', 'careful', ['trust']],
    ['wider, then narrower', 'ask', ['trust', 'careful', 'read-only']],
    ['narrower, then wider', 'trust', ['read-only', 'ask']],
  ])('the permission, %s: as it was said last', async (_, was, sets) => {
    const mode = async (its: Its, ...to: readonly string[]): Promise<void> => {
      for (const one of to) await its.ask({ kind: 'mode', mode: one });
    };
    const its = await after((one) => mode(one, was), (one) => mode(one, ...sets));
    expect(await its.seen()).toMatchObject({ mode: sets.at(-1), running: true });
  });

  it('the model, and how hard it thinks: the next question is put to it', async () => {
    const its = await after(nothing, async ({ ask }) => {
      await ask({ kind: 'model', name: 'other' });
      await ask({ kind: 'thinking', level: 'high' });
    });
    expect(its.models()).toEqual(['other high']);
  });

  it('the model, chosen as a turn begins: it is asked, and is the one of the session', async () => {
    const its = await begun(true);
    await its.ask({ kind: 'model', name: 'main' });
    await its.ask({ kind: 'send', text: 'Look around.' });
    // Nothing of the turn is in the record yet.
    expect(its.turns()).toBe(0);
    await its.ask({ kind: 'model', name: 'other' });
    await until(its.waits);
    expect(its.models()).toEqual(['other']);
    await its.crash();
    await its.seen();
    await its.ask({ kind: 'send', text: 'And now.' });
    await until(its.waits);
    expect(its.models()).toEqual(['other']);
  });

  const folders = async ({ ask }: Its): Promise<readonly string[]> => ((await ask({ kind: 'folders' }))['folders'] as { path: string }[]).map(({ path }) => path);
  const add = (its: Its): Promise<unknown> => its.ask({ kind: 'folders', add: its.beside });

  it('a folder beside the project: worked in', async () => {
    expect(await folders(await after(nothing, add))).toHaveLength(1);
  });

  it('a folder beside the project, taken away: not worked in any more', async () => {
    expect(await folders(await after(add, async (its) => its.ask({ kind: 'folders', remove: (await folders(its))[0] })))).toEqual([]);
  });

  it('what it may spend: the turn gone on with ends by it', async () => {
    const its = await after(nothing, ({ ask }) => ask({ kind: 'budget', tokens: 5 }));
    its.answer();
    await until(() => its.sets().at(-1)?.state === 'paused');
    expect(its.sets().at(-1)).toMatchObject({ why: 'the session\'s budget is spent' });
  });

  const rules = async ({ ask, session }: Its): Promise<readonly unknown[]> => ((await ask({ kind: 'session-rules' }))['allowed'] as { session: string; rules: readonly unknown[] }[]).find((one) => one.session === session)?.rules ?? [];
  /** The step at work asks for a command, and the person lets it, for this session. */
  const allow = async (its: Its): Promise<void> => {
    its.answer({ said: [], calls: [{ tool: 'shell', args: { command: 'git push' } }], cost: { in: 1, out: 1 }, finish: 'calls' });
    await until(() => its.question() !== undefined);
    await its.ask({ kind: 'answer', question: its.question(), value: true, remember: 'session' });
  };

  it('allowed for this session: not asked again', async () => {
    expect(await rules(await after(nothing, allow))).toHaveLength(1);
  });

  it('allowed for this session, and taken back: asked again', async () => {
    const its = await after(
      async (one) => {
        await one.ask({ kind: 'send', text: 'Look around.' });
        await until(one.waits);
        await allow(one);
        await until(one.waits);
        one.answer();
        await until(() => one.lines().some((line) => line.kind === 'turn-end'));
        expect(await rules(one)).toHaveLength(1);
      },
      async (one) => one.ask({ kind: 'session-rules', remove: (await rules(one))[0] }),
    );
    expect(await rules(its)).toEqual([]);
  });
});
