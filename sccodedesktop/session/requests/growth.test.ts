/** How it grows, through what the host does on its beat and what a face asks: whole lives, begun, judged, stopped, set going. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';
import { openHistory, openHome, readGrowth, readSchedules, removeSchedule, setSkill, type Home } from '@sccode/home/store';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { atLeast } from '../../limits.ts';
import type { GrowthStep, GrowthView } from '../grown.ts';
import { openHost } from '../host.ts';
import { setAside } from '../notes.ts';
import type { Notice } from '../protocol.ts';
import type { Session } from '../session.ts';
import { APP_SEED } from '../session.ts';
import { FORMER, pastSession } from '../testing.ts';
import { apart, beginTrial, TRIAL_TURNS, trialOf } from '../trial.ts';
import { readSpent } from '../usage.ts';
import { growth, type Requests } from './growth.ts';
import type { HostParts } from './kit.ts';

// Every change is several git processes: on a computer at work, more than the usual five seconds.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** The project they work in: a folder that is there. */
const SHOP = join(mkdtempSync(join(tmpdir(), 'sccode-growing-')), 'shop');
made.push(dirname(SHOP));
mkdirSync(SHOP);

const FIRST = '- List the files before changing more than two.';
const SECOND = '- Before a change across files, name the files and wait.';
const answer = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 900, out: 100 }, finish: 'end' });
const draft = (line: string, why: string): string => JSON.stringify({ seed: `- Mine.\n${line}`, lines: [{ line, notes: [1, 2] }], why });

/** `working`: commands are shut in. */
function setup(answers: (string | (() => Promise<string>))[] = [], working = true) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-growing-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '- Mine.\n');
  // Written by the person before anything here was said.
  utimesSync(home.seed, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
  let clock = Date.parse('2026-12-10T02:00:00Z');
  const now = (): Date => new Date(clock);
  const notices: Notice[] = [];
  const asked: ModelRequest[] = [];
  const running = { is: false };
  const model: Model = {
    async ask(request) {
      asked.push(request);
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return answer(typeof next === 'string' ? next : await next());
    },
  };
  const session = { get running() { return running.is; }, members: () => [] } as unknown as Session;
  const parts = { home, setup: { timeZone: 'Asia/Shanghai' }, confinement: { working }, history: openHistory(home), now, tell: (notice: Notice) => void notices.push(notice), sessions: () => [session], model: () => ({ name: 'main', model }) } as unknown as HostParts;
  const area = growth(parts);
  /** A turn ended: the host hears it, and the next beat looks. */
  const turnEnded = (): void => area.heard!(session, { kind: 'turn', running: false });
  const beat = async (): Promise<void> => {
    turnEnded();
    await area.beat!(now());
  };
  const ask = async (request: Requests): Promise<GrowthView> => ((await area.handle(request)) as { growth: GrowthView }).growth;
  const steps = async (): Promise<readonly GrowthStep[]> => ((await area.handle({ kind: 'growth-steps' })) as { steps: readonly GrowthStep[] }).steps;
  return { home, area, asked, notices, running, beat, ask, steps, now, to: (iso: string) => void (clock = Date.parse(iso)), history: parts.history };
}

let sessions = 0;
/** A session of the person's from the clock's now, a turn a minute; `bad` of them stopped. */
function record(home: Home, from: string, turns: number, bad = 0, words = (k: number): string => `task ${String(k)}`, project = SHOP): string {
  const id = `s${String((sessions += 1)).padStart(3, '0')}`;
  const at = (step: number): string => new Date(Date.parse(from) + step * 30_000).toISOString();
  const writer = pastSession(home, id, { kind: 'session', at: at(0), format: 1, id, project, app: 'test', parent: null, from: null } as Fact);
  for (let k = 1; k <= turns; k += 1) {
    writer.append({ kind: 'turn-start', at: at(k * 2), n: k, after: k - 1, by: 'person' });
    writer.append({ kind: 'said', at: at(k * 2), who: 'person', text: words(k) });
    writer.append({ kind: 'model', at: at(k * 2), in: 200_000, out: 1000 });
    writer.append({ kind: 'turn-end', at: at(k * 2 + 1), n: k, ...(k <= bad ? { reason: 'stopped' as const, by: 'person' as const } : { reason: 'done' as const }) });
  }
  writer.close();
  return id;
}
/** As many turns as it takes to judge by, besides the two a correction was said in, twice. */
function corrected(home: Home): string {
  const id = record(home, '2026-12-08T02:00:00Z', TRIAL_TURNS + 2);
  writeFileSync(join(home.notes, 'person.md'), [`- 2026-12-08 · correction · List the files before changing more than three. · said "tell me which files first" · from ${id}#3`, `- 2026-12-09 · correction · List the files before changing more than two. · said "which files first, I said" · from ${id}#9 · again ${id}#3`, ''].join('\n'));
  return id;
}

describe('what makes the next beat look', () => {
  it('an undo, as a turn that ended does', async () => {
    const s = setup();
    await s.beat();
    expect(await beginTrial({ home: s.home, history: s.history!, now: s.now }, `- Mine.\n${FIRST}\n`, { by: 'agent', began: 'asked', why: 'w' })).toBeUndefined();
    await s.beat();
    record(s.home, new Date(Date.parse(trialOf(s.home)!.started) + 1000).toISOString(), 4, 4);
    await s.area.beat!(s.now());
    expect(trialOf(s.home)).toBeDefined();
    s.area.heard!({} as Session, { kind: 'fact', line: { kind: 'undo', at: s.now().toISOString(), line: 9, to: 0, by: 'person' } as Line });
    await s.area.beat!(s.now());
    expect(trialOf(s.home)).toBeUndefined();
  });
});

describe('a home of an earlier version', () => {
  it('its seed says what it is in the words of now, once: told in the change record as done by the app, with nothing to take back', async () => {
    const s = setup();
    writeFileSync(s.home.seed, `${FORMER}- Mine.\n`);
    await s.beat();
    const seed = `${apart(APP_SEED).head}- Mine.\n`;
    expect(readFileSync(s.home.seed, 'utf8')).toBe(seed);
    const [first, ...before] = await s.steps();
    expect(first).toMatchObject({ kind: 'other', by: 'app', message: 'the seed explains itself in the words of this version', files: [] });
    expect([first!.can, first!.back]).toEqual([undefined, undefined]);
    await s.beat();
    expect([readFileSync(s.home.seed, 'utf8'), (await s.steps()).length]).toEqual([seed, before.length + 1]);
  });
});

describe('a whole life', () => {
  it('begun by the person\'s words, on trial, taken back; again, taken back: stopped; set going again by the person, and kept', async () => {
    const s = setup([draft(FIRST, 'They asked for the files first, twice.'), draft(SECOND, 'The files first, and a wait.'), draft('- Say the files, then change them.', 'Shorter.')]);
    corrected(s.home);
    await s.beat();
    // On trial, from their words, at once.
    expect(readFileSync(s.home.seed, 'utf8')).toBe(`- Mine.\n${FIRST}\n`);
    expect(await s.ask({ kind: 'growth' })).toMatchObject({
      drafting: { state: 'going', waits: 'trial', last: { tokens: 1000 } },
      trial: { by: 'program', began: 'again', why: 'They asked for the files first, twice.', lines: [{ put: FIRST, notes: [0, 1] }], words: [{ text: 'tell me which files first', turn: 3 }, { text: 'which files first, I said', turn: 9 }], tokens: 1000, before: { turns: TRIAL_TURNS, bad: 0 }, after: { turns: 0 } },
    });
    expect(s.notices.length).toBeGreaterThan(0);

    // Four of its first turns stopped: it cannot stay, and the old seed is back.
    record(s.home, '2026-12-10T03:00:00Z', 4, 4);
    s.to('2026-12-10T04:00:00Z');
    await s.beat();
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n');
    // One draft a day; what the program asked on its own is counted in the usage with the rest.
    expect(s.asked).toHaveLength(1);
    expect(readSpent(s.home)).toMatchObject([{ day: '2026-12-10', what: 'growth', model: 'main', spent: [900, 100, 0, 0, 1] }]);

    s.to('2026-12-11T02:00:00Z');
    await s.beat();
    expect(s.asked).toHaveLength(2);
    const told = JSON.stringify(s.asked[1]!.messages);
    expect(told).toContain('Tried before and taken back');
    expect(told).toContain(`undone, stopped or corrected: 0 in ${String(TRIAL_TURNS)} turns before, 4 in 4 turns on trial`);
    expect(readFileSync(s.home.seed, 'utf8')).toContain(SECOND);
    record(s.home, '2026-12-11T03:00:00Z', 8, 4);
    s.to('2026-12-11T04:00:00Z');
    await s.beat();

    // Two in a row: stopped, saying why, and it waits for the person, however many days pass.
    const stopped = await s.ask({ kind: 'growth' });
    expect(stopped.drafting).toMatchObject({ state: 'stopped', since: '2026-12-11T04:00:00.000Z', waits: 'stopped' });
    expect(stopped.back.map((trial) => trial.why)).toEqual(['They asked for the files first, twice.', 'The files first, and a wait.']);
    s.to('2026-12-14T02:00:00Z');
    await s.beat();
    expect(s.asked).toHaveLength(2);

    expect((await s.ask({ kind: 'growth-going', going: true })).drafting).toMatchObject({ state: 'going' });
    await s.beat();
    expect(s.asked).toHaveLength(3);
    record(s.home, '2026-12-14T03:00:00Z', TRIAL_TURNS, 1);
    s.to('2026-12-14T05:00:00Z');
    await s.beat();
    expect(trialOf(s.home)).toBeUndefined();
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n- Say the files, then change them.\n');
    // What it came from is settled: nothing more to draft from.
    s.to('2026-12-15T02:00:00Z');
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).drafting).toMatchObject({ state: 'going', waits: 'notes', notes: 0, tried: true });
    expect(s.asked).toHaveLength(3);
  });

  it('nothing while anything runs; a draft made when a turn begins waits for its end', async () => {
    const s = setup([async () => ((s.running.is = true), draft(FIRST, 'w'))]);
    corrected(s.home);
    s.running.is = true;
    await s.beat();
    expect(s.asked).toHaveLength(0);
    s.running.is = false;
    await s.beat();
    expect(s.asked).toHaveLength(1);
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n');
    s.running.is = false;
    await s.beat();
    expect(readFileSync(s.home.seed, 'utf8')).toBe(`- Mine.\n${FIRST}\n`);
  });

  it('the person changed the seed while it was being drafted, or while the draft waited: theirs stands, and the draft is let go', async () => {
    for (const waits of [false, true]) {
      const s: ReturnType<typeof setup> = setup([
        async () => {
          if (waits) s.running.is = true;
          else writeFileSync(s.home.seed, '- Mine.\n- And this too.\n');
          return draft(FIRST, 'w');
        },
      ]);
      corrected(s.home);
      await s.beat();
      if (waits) {
        s.running.is = false;
        writeFileSync(s.home.seed, '- Mine.\n- And this too.\n');
        await s.beat();
      }
      expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n- And this too.\n');
      expect(trialOf(s.home)).toBeUndefined();
      expect(readGrowth(s.home).find((line) => line.kind === 'refused')).toMatchObject({ why: 'the seed changed while the draft was made', tokens: 1000, answered: false });
    }
  });

  it('paused by the person: nothing is drafted; a draft that does not hold is let go with its reason and its cost', async () => {
    const s = setup([JSON.stringify({ seed: `${FIRST}\n`, lines: [{ line: FIRST, notes: [1] }], why: 'w' })]);
    corrected(s.home);
    expect((await s.ask({ kind: 'growth-going', going: false })).drafting.state).toBe('paused');
    await s.beat();
    expect(s.asked).toHaveLength(0);
    await s.ask({ kind: 'growth-going', going: true });
    await s.beat();
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n');
    expect((await s.ask({ kind: 'growth' })).drafting.last).toEqual({ at: s.now().toISOString(), tokens: 1000, refused: 'it takes out a line the person wrote: "- Mine."' });
  });

  it('the person takes the trial back; the person edits the seed, and theirs stands', async () => {
    const s = setup([draft(FIRST, 'w'), draft(SECOND, 'w')]);
    corrected(s.home);
    await s.beat();
    await s.ask({ kind: 'trial-back' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n');
    await expect(s.area.handle({ kind: 'trial-back' })).rejects.toThrow('nothing is on trial');
    s.to('2026-12-11T02:00:00Z');
    await s.beat();
    writeFileSync(s.home.seed, '- Mine, reworded.\n');
    await s.beat();
    expect(readGrowth(s.home).at(-1)).toMatchObject({ kind: 'verdict', to: 'person' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine, reworded.\n');
    expect((await s.ask({ kind: 'growth' })).drafting.state).toBe('going');
  });
});

describe('one line of it, changed by the person', () => {
  const rows = async (s: ReturnType<typeof setup>): Promise<string[]> => (await s.ask({ kind: 'growth' })).seed.rows.map((row) => row.text);

  it('other words, out, and a new one; each is their change, and what was said before it is settled', async () => {
    const s = setup();
    await s.beat();
    await s.ask({ kind: 'seed-line', at: 0, was: '- Mine.', now: '- Mine,\nreworded.' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine, reworded.\n');
    expect(readGrowth(s.home).at(-1)).toMatchObject({ kind: 'seed', by: 'person', change: expect.any(String) as string });
    await s.ask({ kind: 'seed-line', at: 1, now: '- And this.' });
    expect(await rows(s)).toEqual(['- Mine, reworded.', '- And this.']);
    await s.ask({ kind: 'seed-line', at: 0, was: '- Mine, reworded.' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- And this.\n');
    expect((await s.steps()).slice(0, 3).map((step) => [step.kind, step.by, step.can])).toEqual([['seed', 'person', 'revert'], ['seed', 'person', 'revert'], ['seed', 'person', 'revert']]);
    // The next look finds nothing the host does not know.
    const known = readGrowth(s.home).length;
    await s.beat();
    expect(readGrowth(s.home)).toHaveLength(known);
  });

  it('the note at its top and the way its lines end stay; one that is not there any more, a key, too much: nothing is changed', async () => {
    const s = setup();
    const text = '<!-- how it works -->\r\n\r\n# Before work\r\n- Mine.\r\n';
    writeFileSync(s.home.seed, text);
    await s.beat();
    const { seed } = await s.ask({ kind: 'growth' });
    expect(seed.rows).toMatchObject([{ text: '' }, { text: '# Before work' }, { text: '- Mine.' }].map((row, at) => ({ at, ...row })));
    for (const [change, why] of [
      [{ at: 2, was: '- Other.', now: '- Mine too.' }, 'that line is not there any more'],
      [{ at: 9, was: '- Mine.' }, 'that line is not there any more'],
      [{ at: 2, was: '- Mine.', now: '- password: hunter22-hunter22' }, 'it holds what looks like a key'],
      [{ at: 2, was: '- Mine.', now: `- ${'x'.repeat(9000)}` }, 'the seed would be'],
      [{ at: 2, was: '- Mine.', now: ' ' }, 'a line needs words'],
    ] as const)
      await expect(s.area.handle({ kind: 'seed-line', ...change })).rejects.toThrow(why);
    expect(readFileSync(s.home.seed, 'utf8')).toBe(text);
    await s.ask({ kind: 'seed-line', at: 2, was: '- Mine.', now: '- Mine too.' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe(text.replace('Mine.', 'Mine too.'));
  });

  it('one written by hand past the limit is made shorter line by line, and not longer', async () => {
    const s = setup();
    const long = Array.from({ length: 5 }, (_, n) => `- ${String(n)}${'x'.repeat(2000)}`);
    writeFileSync(s.home.seed, `${long.join('\n')}\n`);
    await s.beat();
    await s.ask({ kind: 'seed-line', at: 4, was: long[4]! });
    await s.ask({ kind: 'seed-line', at: 0, was: long[0]!, now: `- ${'y'.repeat(1900)}` });
    expect(await rows(s)).toEqual([`- ${'y'.repeat(1900)}`, ...long.slice(1, 4)]);
    writeFileSync(s.home.seed, `${long.join('\n')}\n`);
    await s.beat();
    await expect(s.area.handle({ kind: 'seed-line', at: 5, now: '- One more.' })).rejects.toThrow('the seed would be');
    expect(await rows(s)).toEqual(long);
  });

  it('while a change is on trial: that ends, the seed as the person left it, and what is told of it says so', async () => {
    const s = setup([draft(FIRST, 'w')]);
    corrected(s.home);
    await s.beat();
    record(s.home, '2026-12-10T03:00:00Z', 5, 2);
    s.to('2026-12-10T04:00:00Z');
    expect(await s.ask({ kind: 'growth' })).not.toHaveProperty('ended');
    const told = await s.ask({ kind: 'seed-line', at: 0, was: '- Mine.', now: '- Mine, reworded.' });
    expect(readFileSync(s.home.seed, 'utf8')).toBe(`- Mine, reworded.\n${FIRST}\n`);
    expect(trialOf(s.home)).toBeUndefined();
    expect(told).not.toHaveProperty('trial');
    expect(told.ended).toMatchObject({ lines: [{ put: FIRST }], ended: { to: 'person', by: 'person' }, before: { turns: TRIAL_TURNS, bad: 0 }, after: { turns: 5, bad: 2 } });
    // Said on its own step too, beside the person's; the next look has nothing to add.
    const [theirs, trial] = await s.steps();
    expect(theirs).toMatchObject({ kind: 'seed', by: 'person', can: 'revert' });
    expect(trial).toMatchObject({ kind: 'seed', by: 'app', trial: { ended: { to: 'person' } } });
    const known = readGrowth(s.home).length;
    await s.beat();
    expect(readGrowth(s.home)).toHaveLength(known);
  });

  it('a trial that ended by a change taken back in the record, or one in the file, says so as well', async () => {
    for (const change of [async (s: ReturnType<typeof setup>) => void (await s.history.revert((await s.steps()).find((step) => step.by === 'person')!.id, 'the person')), (s: ReturnType<typeof setup>) => Promise.resolve(writeFileSync(s.home.seed, `- Mine, in the file.\n${FIRST}\n`))]) {
      const s = setup();
      await s.beat();
      await s.ask({ kind: 'seed-line', at: 0, was: '- Mine.', now: '- Mine, reworded.' });
      expect(await beginTrial({ home: s.home, history: s.history!, now: s.now }, `- Mine, reworded.\n${FIRST}\n`, { by: 'agent', began: 'asked', why: 'w' })).toBeUndefined();
      await s.beat();
      expect(trialOf(s.home)).toBeDefined();
      await change(s);
      await s.beat();
      expect(trialOf(s.home)).toBeUndefined();
      expect((await s.ask({ kind: 'growth' })).ended).toMatchObject({ lines: [{ put: FIRST }], ended: { to: 'person', by: 'person' }, after: { turns: 0 } });
      expect(readFileSync(s.home.seed, 'utf8')).toContain(FIRST);
    }
  });
});

describe('what a face is told of it', () => {
  it('what the next change would be drafted from: how many of how many, in the person\'s words', async () => {
    const s = setup();
    await s.ask({ kind: 'growth-going', going: false });
    corrected(s.home);
    writeFileSync(join(s.home.notes, 'self.md'), '- 2026-12-09 · decision · Fewer tables. · by the person\n');
    expect((await s.ask({ kind: 'growth' })).drafting).toMatchObject({ state: 'paused', notes: 3, of: 3, said: [{ text: 'tell me which files first', turn: 3 }, { text: 'which files first, I said', turn: 9 }, { text: '', note: 'Fewer tables.' }] });
  });

  it('each line with the change that put it there, its words and how its trial went; one of the person\'s own has none', async () => {
    const s = setup([draft(FIRST, 'w')]);
    corrected(s.home);
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).seed.rows).toMatchObject([{ text: '- Mine.' }, { text: FIRST, from: { began: 'again', words: [{ turn: 3 }, { turn: 9 }] } }]);
    record(s.home, '2026-12-10T03:00:00Z', TRIAL_TURNS, 1);
    s.to('2026-12-10T05:00:00Z');
    await s.beat();
    const { rows } = (await s.ask({ kind: 'growth' })).seed;
    expect(rows[0]).not.toHaveProperty('from');
    expect(rows[1]!.from).toMatchObject({ ended: { to: 'kept', by: 'ruler' }, before: { turns: TRIAL_TURNS, bad: 0 }, after: { turns: TRIAL_TURNS, bad: 1 } });
  });

  it('a trial turn by turn on both sides, and with how many gone badly the old way comes back', async () => {
    const s = setup([draft(FIRST, 'w')]);
    corrected(s.home);
    await s.beat();
    const id = record(s.home, '2026-12-10T03:00:00Z', 5, 2);
    s.to('2026-12-10T04:00:00Z');
    await s.beat();
    const { trial } = await s.ask({ kind: 'growth' });
    expect(trial!.sides!.before).toHaveLength(TRIAL_TURNS);
    expect(trial!.sides!.before.every((turn) => turn.why === undefined)).toBe(true);
    expect(trial!.sides!.after.map((turn) => [turn.session, turn.turn, turn.why])).toEqual([[id, 1, ['stopped']], [id, 2, ['stopped']], [id, 3, undefined], [id, 4, undefined], [id, 5, undefined]]);
    // None went badly before: the fourth in thirty is over one in ten.
    expect(trial!.most).toBe(4);
  });

  it('a home written before: trials without their lines or notes, a verdict without its numbers', async () => {
    const s = setup();
    writeFileSync(s.home.seed, `- Mine.\n${FIRST}\n`);
    writeFileSync(join(s.home.root, 'growth.jsonl'), [
      { kind: 'trial', at: '2026-11-01T00:00:00.000Z', id: 't-old', by: 'agent', began: 'asked', why: 'They asked.', hash: 'x' },
      { kind: 'verdict', at: '2026-11-02T00:00:00.000Z', trial: 't-old', to: 'kept', by: 'ruler', hash: 'x' },
      { kind: 'trial', at: '2026-11-03T00:00:00.000Z', id: 't-two', by: 'program', began: 'gathered', why: 'w', hash: 'y', lines: [{ put: FIRST }] },
      { kind: 'verdict', at: '2026-11-04T00:00:00.000Z', trial: 't-two', to: 'kept', by: 'ruler', hash: 'y' },
    ].map((line) => `${JSON.stringify(line)}\n`).join(''));
    const { seed } = await s.ask({ kind: 'growth' });
    expect(seed.rows).toEqual([{ at: 0, text: '- Mine.' }, { at: 1, text: FIRST, from: { id: 't-two', at: '2026-11-03T00:00:00.000Z', by: 'program', began: 'gathered', words: [], ended: { at: '2026-11-04T00:00:00.000Z', to: 'kept', by: 'ruler' }, of: 20 } }]);
    // One begun before `growth.jsonl` was kept: with what `trial.json` says.
    writeFileSync(join(s.home.root, 'trial.json'), JSON.stringify({ started: '2026-12-09T00:00:00.000Z', previous: '- Mine.\n', seed: 'z', why: 'long ago' }));
    expect((await s.ask({ kind: 'growth' })).trial).toMatchObject({ why: 'long ago', sides: { before: [], after: [] }, most: 4 });
  });
});

describe('habits', () => {
  const daily = (home: Home): void => {
    for (const day of ['08', '09', '10']) record(home, `2026-12-${day}T01:00:00Z`, 1, 0, () => 'run last night\'s failed tests again and say why');
  };
  it('offered once, never set up by itself; yes makes the schedule, set by the person', async () => {
    const s = setup();
    daily(s.home);
    await s.beat();
    await s.beat();
    const { offers } = await s.ask({ kind: 'growth' });
    expect(offers).toMatchObject([{ project: SHOP, task: "run last night's failed tests again and say why", every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0' }, budget: 350_000, seen: [{}, {}, {}] }]);
    expect(readSchedules(s.home)).toEqual([]);
    expect(s.notices.map((notice) => notice.notice)).not.toContain('schedules-changed');
    expect((await s.ask({ kind: 'offer', offer: offers[0]!.id, yes: true })).offers).toEqual([]);
    // The lists of schedules ask again.
    expect(s.notices.map((notice) => notice.notice)).toContain('schedules-changed');
    expect(readSchedules(s.home)).toMatchObject([{ project: SHOP, task: "run last night's failed tests again and say why", budget: 350_000, timeZone: 'Asia/Shanghai' }]);
    await expect(s.area.handle({ kind: 'offer', offer: offers[0]!.id, yes: true })).rejects.toThrow('that offer is answered already');
    // A step of its own, which can be taken back while the schedule stands.
    const [schedule] = readSchedules(s.home);
    expect((await s.steps()).find((one) => one.kind === 'schedule')).toMatchObject({ offer: { id: offers[0]!.id }, can: 'schedule', schedule: schedule!.id });
    removeSchedule(s.home, schedule!.id);
    expect((await s.steps()).find((one) => one.kind === 'schedule')).not.toHaveProperty('can');
  });

  it('nothing for a folder that is gone, before it was offered or after; nor in words that hold a key', async () => {
    const s = setup();
    const moved = join(dirname(SHOP), 'moved');
    for (const day of ['08', '09', '10']) record(s.home, `2026-12-${day}T01:00:00Z`, 1, 0, () => 'run the tests of the moved project', moved);
    for (const day of ['08', '09', '10']) record(s.home, `2026-12-${day}T06:00:00Z`, 1, 0, () => 'sync the shop with password: hunter22 as every day');
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).offers).toEqual([]);
    mkdirSync(moved);
    s.to('2026-12-11T02:00:00Z');
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).offers).toMatchObject([{ project: moved }]);
    rmSync(moved, { recursive: true });
    expect((await s.ask({ kind: 'growth' })).offers).toEqual([]);
  });

  it('declined: never offered again; one new offer a day at most', async () => {
    const s = setup();
    daily(s.home);
    for (const day of ['08', '09', '10']) record(s.home, `2026-12-${day}T09:00:00Z`, 1, 0, () => 'write up what changed today for the team');
    await s.beat();
    const first = (await s.ask({ kind: 'growth' })).offers;
    expect(first).toHaveLength(1);
    await s.ask({ kind: 'offer', offer: first[0]!.id, yes: false });
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).offers).toEqual([]);
    s.to('2026-12-11T02:00:00Z');
    await s.beat();
    const second = (await s.ask({ kind: 'growth' })).offers;
    expect(second).toHaveLength(1);
    expect(second[0]!.task).not.toBe(first[0]!.task);
    await s.ask({ kind: 'offer', offer: second[0]!.id, yes: false });
    s.to('2026-12-12T02:00:00Z');
    await s.beat();
    expect((await s.ask({ kind: 'growth' })).offers).toEqual([]);
  });
});

describe('the steps', () => {
  it('a note by whose doing it is there: kept by itself, or noted by the person', async () => {
    const s = setup();
    await s.steps();
    const file = join(s.home.notes, 'person.md');
    const kept = '- 2026-12-10 · fact · Works in Berlin. · said "I am in Berlin" · from a#1 · by review\n';
    writeFileSync(file, kept);
    await s.history.keep('kept by review (fact): Works in Berlin.');
    writeFileSync(file, `${kept}- 2026-12-10 · fact · Uses pnpm. · by the person\n`);
    await s.history.keep('the person noted (fact): Uses pnpm.');
    expect((await s.steps()).slice(0, 2).map((step) => [step.kind, step.by, step.notes, step.words.map((words) => words.text)])).toEqual([
      ['note', 'person', [{ kind: 'fact', text: 'Uses pnpm.' }], []],
      ['note', 'app', [{ kind: 'fact', text: 'Works in Berlin.' }], ['I am in Berlin']],
    ]);
    // Deleted, it is set aside as well: what is shown is the line that went.
    writeFileSync(file, '- 2026-12-10 · fact · Uses pnpm. · by the person\n');
    setAside(s.home, kept.trim(), '2026-12-10');
    await s.history.keep('the person forgot (person): Works in Berlin.');
    expect((await s.steps())[0]).toMatchObject({ kind: 'note', by: 'person', notes: [{ text: 'Works in Berlin.' }], files: [{ path: 'notes/person.md', lines: [{ kind: 'del' }] }] });
  });

  it('notes and the seed found changed after a turn, where nothing shuts commands in: not said to be the person\'s', async () => {
    for (const working of [false, true]) {
      const s = setup([], working);
      await s.beat();
      writeFileSync(s.home.seed, '- Mine.\n- Another.\n');
      await s.history.keep('changes found after turn 4 of session x');
      writeFileSync(join(s.home.notes, 'self.md'), '- 2026-12-10 · fact · Uses pnpm.\n');
      await s.history.keep('changes found during turn 5 of session x');
      writeFileSync(join(s.home.notes, 'self.md'), '- 2026-12-10 · fact · Uses npm.\n');
      await s.history.keep('changes found before turn 6 of session x');
      expect((await s.steps()).slice(0, 3).map((step) => [step.kind, step.by])).toEqual([['note', 'person'], ['note', working ? 'person' : undefined], ['seed', working ? 'person' : undefined]]);
    }
  });

  it('while a turn runs there, a changed seed is looked at once it is over', async () => {
    for (const working of [false, true]) {
      const s = setup([], working);
      await s.beat();
      s.running.is = true;
      writeFileSync(s.home.seed, '- Mine.\n- Another.\n');
      await s.area.beat!(s.now());
      expect(readGrowth(s.home)).toHaveLength(working ? 2 : 1);
      s.running.is = false;
      await s.beat();
      expect(readGrowth(s.home).map((line) => line.kind === 'seed' && line.by)).toEqual(['person', 'person']);
    }
  });

  it('each with what began it, what changed, how it went, and how it can be taken back', async () => {
    const s = setup([draft(FIRST, 'They asked for the files first, twice.')]);
    const id = corrected(s.home);
    await s.history.keep('remember (correction): List the files before changing more than two.');
    await s.beat();
    // A skill written in a turn of theirs.
    mkdirSync(join(s.home.skills, 'release'));
    writeFileSync(join(s.home.skills, 'release', 'SKILL.md'), '---\nname: release\ndescription: Release notes.\n---\n');
    await s.history.keep(`changes found after turn 4 of session ${id}`);

    const running = await s.steps();
    expect(running.map((step) => [step.kind, step.by, step.can])).toEqual([['skill', undefined, 'revert'], ['seed', 'app', 'trial'], ['note', 'agent', 'revert'], ['began', 'app', undefined]]);
    expect(running[0]).toMatchObject({ skill: 'release', words: [{ text: 'task 4', session: id, turn: 4 }] });
    expect(running[1]).toMatchObject({ trial: { lines: [{ put: FIRST }] }, words: [{ text: 'tell me which files first' }, { text: 'which files first, I said' }], files: [{ path: 'seed.md', lines: [{ kind: 'add', text: FIRST }] }] });
    expect(running[2]).toMatchObject({ notes: [{ kind: 'correction', text: 'List the files before changing more than three.' }, { kind: 'correction', text: 'List the files before changing more than two.' }] });

    // How it ended is said on the same step, not on one more.
    record(s.home, '2026-12-10T03:00:00Z', 4, 4);
    s.to('2026-12-10T04:00:00Z');
    await s.beat();
    const ended = await s.steps();
    expect(ended).toHaveLength(4);
    expect(ended[1]).toMatchObject({ kind: 'seed', back: { at: expect.any(String) as unknown }, trial: { ended: { to: 'back', by: 'ruler' }, before: { bad: 0 }, after: { turns: 4, bad: 4 }, against: [{ turn: 1, why: ['stopped'], words: 'task 1' }, {}, {}, {}] } });
    expect(ended[1]!.can).toBeUndefined();

    // A change taken back is the same step, dimmed, and can be restored.
    const note = ended[2]!;
    await s.history.revert(note.id, 'the person');
    const back = (await s.steps()).find((step) => step.id === note.id)!;
    expect(back.back?.change).toMatch(/^[0-9a-f]{40}$/);
    expect(back.can).toBeUndefined();
    await s.history.revert(back.back!.change!, 'the person');
    expect((await s.steps()).find((step) => step.id === note.id)).toMatchObject({ can: 'revert' });
  });

  it('a trial that has ended says how many turns it was to take then, whatever they take now; one from before that was written took twenty', async () => {
    const s = setup([draft(FIRST, 'w')]);
    corrected(s.home);
    await s.beat();
    expect((await s.steps()).find((step) => step.kind === 'seed')).toMatchObject({ trial: { of: TRIAL_TURNS } });
    record(s.home, '2026-12-10T03:00:00Z', TRIAL_TURNS);
    s.to('2026-12-10T08:00:00Z');
    await s.beat();
    const file = join(s.home.root, 'growth.jsonl');
    const lines = readFileSync(file, 'utf8');
    expect(lines).toContain(`"of":${String(TRIAL_TURNS)}`);
    expect((await s.steps()).find((step) => step.kind === 'seed')).toMatchObject({ trial: { ended: { to: 'kept' }, of: TRIAL_TURNS } });
    writeFileSync(file, lines.replace(`"of":${String(TRIAL_TURNS)},`, ''));
    expect((await s.steps()).find((step) => step.kind === 'seed')).toMatchObject({ trial: { ended: { to: 'kept' }, of: 20 } });
  });

  it('what the person did with a skill in the window is said as theirs, by its name', async () => {
    const s = setup();
    mkdirSync(join(s.home.skills, 'release'));
    writeFileSync(join(s.home.skills, 'release', 'SKILL.md'), '---\nname: Release notes\ndescription: d\n---\n');
    await s.history.keep('the person installed the skill Release notes (from /work/skills (old))');
    setSkill(s.home, join(s.home.skills, 'release'), { off: s.now().toISOString() });
    await s.history.keep('the person turned off the skill Release notes');
    setSkill(s.home, join(s.home.skills, 'release'), undefined);
    await s.history.keep('the person turned on the skill Release notes');
    rmSync(join(s.home.skills, 'release'), { recursive: true });
    await s.history.keep('the person removed the skill Release notes');
    expect((await s.steps()).slice(0, 4)).toMatchObject(['removed', 'on', 'off', 'installed'].map((did) => ({ kind: 'skill', by: 'person', skill: 'Release notes', did, can: 'revert' })));
    // What it is set to is not a change to read: only the skill's own files are.
    expect((await s.steps()).slice(0, 4).map((step) => step.files.length)).toEqual([1, 0, 0, 1]);
  });

  it('two taken back in a row is a step of its own: the breaker tripped', async () => {
    const s = setup([draft(FIRST, 'w'), draft(SECOND, 'w')]);
    corrected(s.home);
    for (const day of ['10', '11']) {
      s.to(`2026-12-${day}T02:00:00Z`);
      await s.beat();
      record(s.home, `2026-12-${day}T03:00:00Z`, 4, 4);
      s.to(`2026-12-${day}T04:00:00Z`);
      await s.beat();
    }
    expect((await s.steps()).filter((step) => step.kind === 'stopped')).toHaveLength(1);
  });
});

describe('from a face', () => {
  it('asked over the protocol: where it stands, its steps, and what cannot be done said as the reason', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-growing-'));
    made.push(root);
    const host = openHost({ home: join(root, '.sccode'), scheduleEveryMs: 0, timeZone: 'UTC' }, () => undefined);
    expect(await host.handle({ id: 1, kind: 'growth' })).toMatchObject({ ok: true, growth: { drafting: { state: 'going', waits: 'notes', notes: 0, of: 3, turns: 0, turnsOf: TRIAL_TURNS }, offers: [], aside: [], skills: [], back: [] } });
    expect(await host.handle({ id: 2, kind: 'growth-steps' })).toMatchObject({ ok: true, steps: [], more: false });
    expect(await host.handle({ id: 3, kind: 'trial-back' })).toEqual({ id: 3, ok: false, error: 'nothing is on trial' });
    expect(await host.handle({ id: 4, kind: 'skill-back', skill: 'x' })).toEqual({ id: 4, ok: false, error: 'x is not set aside' });
    await host.close();
  });
});
