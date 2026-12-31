/** Skills the agent wrote, judged by the turns that used them and by how their scripts ran: taken out of use when they do harm, and put back. */

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';
import { keepGrowth, openHistory, openHome, readGrowth, type AsideLine, type History, type Home } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { bringBack, judgeSkills, noticeSkills, putBack, putBackVersion, skillsOnTrial, writtenIn } from './aside.ts';
import { layersFor } from './prompt.ts';
import { fingerprintOf } from './redo.ts';
import { openSession, type Session, type SessionSetup } from './session.ts';
import { findSkills, usable } from './skills.ts';
import { pastSession, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-aside-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  for (const name of ['notes', 'mine']) {
    mkdirSync(join(home.skills, name));
    writeFileSync(join(home.skills, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}.\n---\n`);
  }
  return home;
}
type Step = 'write' | 'use' | 'mine' | 'plain';
/** A session of the person's, a turn a minute, each doing one thing with a skill and ending as `end` says. */
function record(home: Home, id: string, from: string, steps: readonly Step[], end: (k: number) => 'done' | 'stopped' = () => 'done') {
  const at = (step: number): string => new Date(Date.parse(from) + step * 30_000).toISOString();
  const writer = pastSession(home, id, { kind: 'session', at: at(0), format: 1, id, project: '/p', app: 'test', parent: null, from: null } as Fact);
  steps.forEach((step, k) => {
    const n = k + 1;
    writer.append({ kind: 'turn-start', at: at(n * 2), n, after: k, by: 'person' });
    if (step !== 'plain') {
      const call = step === 'write' ? { tool: 'write', args: { path: join(home.skills, 'notes', 'SKILL.md'), content: 'x' } } : { tool: 'read', args: { path: join(home.skills, step === 'use' ? 'notes' : 'mine', 'SKILL.md') } };
      writer.append({ kind: 'call', at: at(n * 2), id: `c${String(n)}.1`, ...call });
    }
    const reason = end(n);
    writer.append({ kind: 'turn-end', at: at(n * 2 + 1), n, reason, ...(reason === 'stopped' ? { by: 'person' as const } : {}) });
  });
  writer.close();
}
const inUse = (home: Home): string[] => usable(findSkills({ home, folders: [], user: undefined })).map((skill) => skill.name);
const times = (step: Step, count: number): Step[] => Array.from({ length: count }, () => step);
const now = (): Date => new Date('2026-12-20T09:00:00Z');

describe('a version held back, of a skill that was out of use', () => {
  it('as it was before, and out of use still, whatever looks at what changed in that moment', async () => {
    const home = setup();
    const history = openHistory(home);
    const file = join(home.skills, 'notes', 'SKILL.md');
    const text = readFileSync(file, 'utf8');
    const first = (await history.keep(writtenIn(1, 'a')))!;
    const was: AsideLine = { kind: 'aside', at: '2026-12-19T09:00:00Z', id: 'a-1', skill: 'notes', version: first, used: { turns: 9, bad: 6, undone: 6, stopped: 0, corrected: 0 }, others: { turns: 9, bad: 0, undone: 0, stopped: 0, corrected: 0 } };
    keepGrowth(home, was);
    for (const more of ['Two.', 'Three.']) {
      writeFileSync(file, `${text}\n${more}\n`);
      await history.keep(writtenIn(1, 'b'));
      const [, brought] = await Promise.all([noticeSkills(home, history, now), bringBack(home, history, 'notes', first, 'held back', was, now), noticeSkills(home, history, now)]);
      expect(brought).toHaveProperty('id');
      await noticeSkills(home, history, now);
      expect(readFileSync(file, 'utf8')).toBe(text);
      expect(inUse(home)).toEqual(['mine']);
    }
    // Written and put back by whoever wrote it: nothing is left to bring back, and it is out of use as before.
    writeFileSync(file, `${text}\nFour.\n`);
    await history.keep(writtenIn(1, 'b'));
    writeFileSync(file, text);
    await history.keep(writtenIn(2, 'b'));
    expect(await bringBack(home, history, 'notes', first, 'held back', was, now)).toHaveProperty('error');
    await noticeSkills(home, history, now);
    expect(inUse(home)).toEqual(['mine']);
  });
});

describe('a skill set aside while nothing could be kept', () => {
  it('stays so when the history first has it, which is no writing anew; written again, it is in use', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20));
    record(home, 'b', '2026-12-02T09:00:00Z', ['write', ...times('use', 8)], () => 'stopped');
    expect(await judgeSkills(home, undefined, now)).toEqual(['notes']);
    expect(readGrowth(home).findLast((line) => line.kind === 'aside')).not.toHaveProperty('version');
    // Kept days later, by the clock of this computer: long after it was set aside.
    const history = openHistory(home);
    await history.keep('changes found at the first look');
    expect((await history.versions()).get('skills/notes')).toHaveLength(1);
    await noticeSkills(home, history, now);
    expect(await judgeSkills(home, history, now)).toEqual([]);
    expect(inUse(home)).toEqual(['mine']);
    writeFileSync(join(home.skills, 'notes', 'SKILL.md'), '---\nname: notes\ndescription: Does notes otherwise.\n---\n');
    await history.keep(writtenIn(1, 'c'));
    await noticeSkills(home, history, now);
    expect(inUse(home).sort()).toEqual(['mine', 'notes']);
  });

  it('written again before the history first has it, it is in use', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20));
    record(home, 'b', '2026-12-02T09:00:00Z', ['write', ...times('use', 8)], () => 'stopped');
    expect(await judgeSkills(home, undefined, now)).toEqual(['notes']);
    record(home, 'c', '2026-12-21T09:00:00Z', ['write']);
    const history = openHistory(home);
    await history.keep('changes found at the first look');
    await noticeSkills(home, history, now);
    expect(inUse(home).sort()).toEqual(['mine', 'notes']);
  });
});

describe('a skill earlier tasks went worse with', () => {
  /** What the redo keeps of a task done again with the skill as it is now. */
  const redone = (home: Home, at: string, turn: number, came: 'better' | 'same' | 'worse'): void =>
    appendFileSync(join(home.root, 'redone.jsonl'), `${JSON.stringify({ at, skill: { name: 'notes', fingerprint: fingerprintOf(join(home.skills, 'notes')) }, task: { words: 'a task', session: 'a', turn, without: [], with: [], came }, why: [], by: 'a', runs: { without: [], with: [] } })}\n`);
  const on = (day: number) => (): Date => new Date(Date.UTC(2026, 11, day));

  it.each(['same', 'better'] as const)('put back by the person, it stays whatever else is done again and comes out %s; worse once more, it is out of use again', async (later) => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', ['write']);
    redone(home, on(2)().toISOString(), 1, 'worse');
    expect(await judgeSkills(home, undefined, on(3))).toEqual(['notes']);
    expect(await putBack(home, undefined, 'notes', on(4))).toBe(true);
    redone(home, on(5)().toISOString(), 2, later);
    expect(await judgeSkills(home, undefined, on(6))).toEqual([]);
    expect(inUse(home).sort()).toEqual(['mine', 'notes']);
    redone(home, on(7)().toISOString(), 3, 'worse');
    redone(home, on(8)().toISOString(), 4, later);
    expect(await judgeSkills(home, undefined, on(9))).toEqual(['notes']);
    expect(inUse(home)).toEqual(['mine']);
  });

  it('written otherwise it is in use, and out of use once it is as it was then: that was not the person', async () => {
    const home = setup();
    const file = join(home.skills, 'notes', 'SKILL.md');
    const was = readFileSync(file, 'utf8');
    record(home, 'a', '2026-12-01T09:00:00Z', ['write']);
    redone(home, on(2)().toISOString(), 1, 'worse');
    expect(await judgeSkills(home, undefined, on(3))).toEqual(['notes']);
    record(home, 'b', '2026-12-04T09:00:00Z', ['write']);
    writeFileSync(file, `${was}\nOtherwise.\n`);
    expect(await judgeSkills(home, undefined, on(5))).toEqual([]);
    expect(inUse(home).sort()).toEqual(['mine', 'notes']);
    writeFileSync(file, was);
    expect(await judgeSkills(home, undefined, on(6))).toEqual(['notes']);
    expect(inUse(home)).toEqual(['mine']);
  });
});

describe('a skill the agent wrote', () => {
  it('its uses counted since it was last written; too few say nothing', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20));
    record(home, 'b', '2026-12-02T09:00:00Z', ['use', 'write', ...times('use', 7)], () => 'stopped');
    expect(await skillsOnTrial(home)).toMatchObject([{ skill: 'notes', of: 8, used: { turns: 7, bad: 7 }, others: { turns: 21 } }]);
    expect(await judgeSkills(home, undefined, now)).toEqual([]);
  });

  it('clearly worse: set aside, no longer told to the model, its files untouched; put back by the person, counted anew', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20));
    record(home, 'b', '2026-12-02T09:00:00Z', ['write', ...times('use', 8)], (k) => (k % 2 === 0 ? 'stopped' : 'done'));
    expect(await judgeSkills(home, undefined, now)).toEqual(['notes']);
    expect(readGrowth(home)).toMatchObject([{ kind: 'aside', skill: 'notes', used: { turns: 8, bad: 4, stopped: 4 }, others: { bad: 0 }, against: [{ session: 'b', turn: 2, why: ['stopped'] }, {}, {}, {}] }]);
    expect(inUse(home)).toEqual(['mine']);
    const where = { today: now(), timeZone: 'UTC', computer: 'a computer', shell: 'sh', project: '/p', lock: { confined: true, mode: 'ask' as const }, files: '/f', home: home.root };
    expect(usable(layersFor(home, where).surroundings.skills).map((skill) => skill.name)).toEqual(['mine']);
    expect(await judgeSkills(home, undefined, now)).toEqual([]);

    expect(await putBack(home, undefined, 'notes', now)).toBe(true);
    expect(await putBack(home, undefined, 'notes', now)).toBe(false);
    expect(inUse(home)).toEqual(['mine', 'notes']);
    // What was held against it before does not set it aside again.
    expect(await judgeSkills(home, undefined, now)).toEqual([]);
    expect(await skillsOnTrial(home)).toMatchObject([{ skill: 'notes', used: { turns: 0 } }]);
  });

  it('going as well as the rest: left alone', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20), (k) => (k % 4 === 0 ? 'stopped' : 'done'));
    record(home, 'b', '2026-12-02T09:00:00Z', ['write', ...times('use', 12)], (k) => (k % 4 === 0 ? 'stopped' : 'done'));
    expect(await judgeSkills(home, undefined, now)).toEqual([]);
  });
});

describe('a skill the person brought', () => {
  it('is theirs: not judged, however its turns go', async () => {
    const home = setup();
    record(home, 'a', '2026-12-01T09:00:00Z', times('plain', 20));
    record(home, 'b', '2026-12-02T09:00:00Z', times('mine', 12), () => 'stopped');
    expect(await skillsOnTrial(home)).toEqual([]);
    expect(await judgeSkills(home, undefined, now)).toEqual([]);
  });
});

/** How a skill's script ended, as the shell gives it back. */
const ENDS = {
  works: { ok: true, text: 'Wrote 3 files.' },
  breaks: { ok: false, text: '/h/.sccode/skills/notes/run.sh: line 2: tidy-up: command not found\n(exit code 127)' },
  fails: { ok: false, text: 'The server did not answer.\n(exit code 1)' },
  tests: { ok: false, text: ' 3 failed | 12 passed\n(exit code 1)' },
} as const;

describe('a skill whose scripts are run, over days', () => {
  afterEach(() => {
    delete process.env['GIT_COMMITTER_DATE'];
  });
  /** A home with a history, where the agent wrote `notes` in the first turn of the session `w`, the day before. */
  async function life() {
    const home = setup();
    const history = openHistory(home);
    const skill = readFileSync(join(home.skills, 'notes', 'SKILL.md'));
    rmSync(join(home.skills, 'notes'), { recursive: true });
    process.env['GIT_COMMITTER_DATE'] = '2026-11-30T09:00:00Z';
    await history.keep('changes found at the first look');
    let sessions = 0;
    const write = async (at: string, text: string, message?: string): Promise<void> => {
      const id = `w${String((sessions += 1))}`;
      if (message === undefined) record(home, id, at, ['write']);
      process.env['GIT_COMMITTER_DATE'] = new Date(Date.parse(at) + 60_000).toISOString();
      mkdirSync(join(home.skills, 'notes'), { recursive: true });
      writeFileSync(join(home.skills, 'notes', 'SKILL.md'), skill);
      writeFileSync(join(home.skills, 'notes', 'run.sh'), text);
      await history.keep(message ?? writtenIn(1, id));
    };
    /** A session of `day`, a turn for each end. */
    const day = (at: string, ...ends: (keyof typeof ENDS)[]): void => {
      const id = `r${String((sessions += 1))}`;
      const moment = (step: number): string => new Date(Date.parse(at) + step * 60_000).toISOString();
      const writer = pastSession(home, id, { kind: 'session', at: moment(0), format: 1, id, project: '/p', app: 'test', parent: null, from: null } as Fact);
      ends.forEach((end, k) => {
        writer.append({ kind: 'turn-start', at: moment(k), n: k + 1, after: k, by: 'person' });
        writer.append({ kind: 'call', at: moment(k), id: `c${String(k + 1)}.1`, tool: 'shell', args: { command: `sh ${join(home.skills, 'notes', 'run.sh')}` } });
        writer.append({ kind: 'result', at: moment(k), call: `c${String(k + 1)}.1`, ...ENDS[end] });
        writer.append({ kind: 'turn-end', at: moment(k), n: k + 1, reason: 'done' });
      });
      writer.close();
    };
    const script = (): string => readFileSync(join(home.skills, 'notes', 'run.sh'), 'utf8');
    return { home, history, write, day, script, judge: () => judgeSkills(home, history, now) };
  }

  it('one that has worked is not taken away over one bad day; broken on the next one too, it is', async () => {
    const s = await life();
    await s.write('2026-12-01T09:00:00Z', 'v1');
    s.day('2026-12-02T09:00:00Z', 'works', 'works');
    s.day('2026-12-03T09:00:00Z', 'breaks', 'breaks', 'breaks', 'breaks');
    expect(await s.judge()).toEqual([]);
    expect(await skillsOnTrial(s.home, s.history)).toMatchObject([{ skill: 'notes', broke: 4, against: [{ why: ['broke'], said: 'run.sh: line 2: tidy-up: command not found' }, {}, {}, {}] }]);
    s.day('2026-12-05T09:00:00Z', 'breaks');
    expect(await s.judge()).toEqual(['notes']);
  });

  it('what it checked did not pass: that is its work, however often', async () => {
    const s = await life();
    await s.write('2026-12-01T09:00:00Z', 'v1');
    s.day('2026-12-02T09:00:00Z', 'tests', 'tests', 'tests');
    s.day('2026-12-03T09:00:00Z', 'tests', 'tests');
    expect(await s.judge()).toEqual([]);
    expect(await skillsOnTrial(s.home, s.history)).toMatchObject([{ broke: 0, against: [] }]);
  });

  it('an error that does not say whose it is: counted while it has never worked, not after', async () => {
    const never = await life();
    await never.write('2026-12-01T09:00:00Z', 'v1');
    never.day('2026-12-02T09:00:00Z', 'fails', 'fails', 'fails');
    expect(await never.judge()).toEqual(['notes']);
    const once = await life();
    await once.write('2026-12-01T09:00:00Z', 'v1');
    once.day('2026-12-02T09:00:00Z', 'works', 'fails', 'fails');
    once.day('2026-12-03T09:00:00Z', 'fails', 'fails');
    expect(await once.judge()).toEqual([]);
  });

  it('a changed one that breaks: the version before is back, not one that broke itself; the one taken back can be had again', async () => {
    const s = await life();
    await s.write('2026-12-01T09:00:00Z', 'v1');
    s.day('2026-12-02T09:00:00Z', 'works');
    await s.write('2026-12-03T09:00:00Z', 'v2');
    s.day('2026-12-03T10:00:00Z', 'breaks');
    await s.write('2026-12-04T09:00:00Z', 'v3');
    s.day('2026-12-04T10:00:00Z', 'breaks', 'breaks', 'breaks');
    process.env['GIT_COMMITTER_DATE'] = '2026-12-04T12:00:00Z';
    expect(await s.judge()).toEqual(['notes']);
    expect(s.script()).toBe('v1');
    expect(inUse(s.home)).toEqual(['mine', 'notes']);
    const versions = (await s.history.versions()).get('skills/notes')!;
    expect(readGrowth(s.home)).toMatchObject([{ kind: 'aside', skill: 'notes', why: 'broke', version: versions[1]!.id, former: versions[3]!.id, change: versions[0]!.id, against: [{ turn: 1 }, { turn: 2 }, { turn: 3 }] }]);
    expect(versions[0]!.message).toBe('the skill notes is back as it was before: its scripts did not work in 3 turns in a row (run.sh: line 2: tidy-up: command not found)');
    // Counted anew as what it is now, and still the agent's.
    expect(await s.judge()).toEqual([]);
    expect(await skillsOnTrial(s.home, s.history)).toMatchObject([{ skill: 'notes', broke: 0 }]);

    process.env['GIT_COMMITTER_DATE'] = '2026-12-21T12:00:00Z';
    expect(await putBack(s.home, s.history, 'notes', now)).toBe(true);
    expect(s.script()).toBe('v3');
    expect(await s.judge()).toEqual([]);
  });

  it('one the person changed by hand is theirs from then on, also where the agent wrote it first', async () => {
    const s = await life();
    await s.write('2026-12-01T09:00:00Z', 'v1');
    await s.write('2026-12-02T09:00:00Z', 'by hand', 'changes found before turn 1 of session r2');
    s.day('2026-12-02T10:00:00Z', 'breaks', 'breaks', 'breaks');
    s.day('2026-12-03T10:00:00Z', 'breaks');
    expect(await s.judge()).toEqual([]);
    expect(await skillsOnTrial(s.home, s.history)).toEqual([]);
    // Taken back in the history: what stands is the agent's again.
    process.env['GIT_COMMITTER_DATE'] = '2026-12-04T09:00:00Z';
    await s.history.revert((await s.history.versions()).get('skills/notes')![0]!.id, 'the person');
    expect(s.script()).toBe('v1');
    expect(await skillsOnTrial(s.home, s.history)).toMatchObject([{ skill: 'notes', broke: 0 }]);
  });

  it('set aside by an older sccode, with no version in its line: still set aside, and in use again once written anew', async () => {
    const s = await life();
    await s.write('2026-12-01T09:00:00Z', 'v1');
    const count = { turns: 9, bad: 5, undone: 0, stopped: 5, corrected: 0 };
    keepGrowth(s.home, { kind: 'aside', at: '2026-12-05T09:00:00.000Z', id: 'a-1', skill: 'notes', used: count, others: count });
    expect(await s.judge()).toEqual([]);
    expect(inUse(s.home)).toEqual(['mine']);
    await s.write('2026-12-06T09:00:00Z', 'v2');
    await s.judge();
    expect(inUse(s.home)).toEqual(['mine', 'notes']);
    expect(readGrowth(s.home).at(-1)).toMatchObject({ kind: 'put-back', skill: 'notes', changed: true });
  });
});

describe('at work', () => {
  const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
  const said = (calls: Answer['calls'] = []): Answer => ({ said: calls.length > 0 ? [] : [{ type: 'text', text: 'Done.' }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
  type Told = readonly { readonly tool: string; readonly args: unknown }[];
  /** A home, and sessions in it; a turn does the calls it is given, all in one answer. */
  function work() {
    const root = mkdtempSync(join(tmpdir(), 'sccode-at-work-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '');
    const project = join(root, 'project');
    mkdirSync(project);
    const session = (more: Partial<SessionSetup> = {}) => {
      const waiting: (() => Told)[] = [];
      const asked: Request[] = [];
      const model: Model = {
        async ask(request) {
          asked.push(request);
          return said(waiting.shift()?.() ?? []);
        },
      };
      const its = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, mode: 'trust', timeZone: 'UTC', snapshots: false, ...more });
      open.push(its);
      const turn = async (...calls: Told): Promise<void> => {
        if (calls.length > 0) waiting.push(() => calls);
        await its.send('Go on.');
      };
      /** A turn of several answers, each made when the model is asked. */
      const answers = async (...steps: (() => Told)[]): Promise<void> => {
        waiting.push(...steps);
        await its.send('Go on.');
      };
      return { its, turn, answers, asked, heard: () => its.lines().flatMap((line: Line) => (line.kind === 'said' && line.who === 'app' ? [line.text ?? ''] : [])).join('\n') };
    };
    const folder = join(home.skills, 'tidy');
    const write = (script: string, name = 'tidy') => [
      { tool: 'write', args: { path: join(home.skills, name, 'SKILL.md'), content: `---\nname: ${name}\ndescription: Tidies.\n---\n\nRun run.sh.\n` } },
      { tool: 'write', args: { path: join(home.skills, name, 'run.sh'), content: script } },
    ];
    const run = { tool: 'shell', args: { command: `sh '${join(folder, 'run.sh')}' 2>&1 | tail -5` } };
    const script = (): string | undefined => (existsSync(join(folder, 'run.sh')) ? readFileSync(join(folder, 'run.sh'), 'utf8') : undefined);
    return { home, history: (): History => openHistory(home), session, folder, write, run, script };
  }
  const BROKEN = 'echo begin\nno-such-program\n';
  const asides = (home: Home): AsideLine[] => readGrowth(home).filter((line) => line.kind === 'aside');

  it('a new skill whose script fails is set aside after three turns that ran it, and the model is told once, where its text is', async () => {
    const w = work();
    const s = w.session();
    await s.turn(...w.write(BROKEN));
    await s.turn(w.run);
    await s.turn(w.run);
    expect(inUse(w.home)).toEqual(['tidy']);
    await s.turn(w.run);
    expect(inUse(w.home)).toEqual([]);
    expect(w.script()).toBe(BROKEN);
    expect(asides(w.home)).toMatchObject([{ skill: 'tidy', why: 'broke', against: [{ session: s.its.id, turn: 2, why: ['broke'], said: expect.stringContaining('no-such-program') as string }, { turn: 3 }, { turn: 4 }] }]);
    await s.turn();
    await s.turn();
    const told = s.heard().split('\n').filter((line) => line.startsWith('Your skill "tidy" was set aside'));
    expect(told).toHaveLength(1);
    expect(told[0]).toContain('its scripts did not work in 3 turns in a row');
    expect(told[0]).toContain(`Its files are still in ${w.folder}`);
    // A session begun after it has nothing said to it, and no such skill.
    const next = w.session();
    await next.turn();
    expect(next.heard()).not.toContain('tidy');
    expect(next.asked[0]!.system).not.toContain('tidy');

    // Mended, it is in use at once, before the turn ends.
    await s.turn(...w.write('echo mended\n'), w.run);
    expect(inUse(w.home)).toEqual(['tidy']);
    expect(s.asked.at(-1)!.messages.map((message) => JSON.stringify(message.parts)).join()).toContain('- tidy: Tidies.');
  });

  it('one that works stays, however long; one failing once and mended does too', async () => {
    const w = work();
    const s = w.session();
    await s.turn(...w.write('echo fine\n'));
    for (let k = 0; k < 4; k += 1) await s.turn(w.run);
    await s.turn(...w.write(BROKEN));
    await s.turn(w.run, ...w.write('echo again\n'), w.run);
    await s.turn(w.run);
    expect(readGrowth(w.home)).toEqual([]);
    expect(inUse(w.home)).toEqual(['tidy']);
  });

  it('a changed one falls back to how it was, whatever wrote the change; the model is told how to see what was taken back', async () => {
    const w = work();
    const s = w.session();
    await s.turn(...w.write('echo fine\n'));
    await s.turn(w.run);
    // Not by a hand whose arguments say what is written: from inside the folder.
    await s.turn({ tool: 'shell', args: { command: `cd '${w.home.skills}' && cd tidy && printf 'no-such-program\\n' > run.sh` } });
    for (let k = 0; k < 3; k += 1) await s.turn(w.run);
    expect(w.script()).toBe('echo fine\n');
    expect(inUse(w.home)).toEqual(['tidy']);
    const [line] = asides(w.home);
    await s.turn();
    const show = /What was taken back: (git .*)$/m.exec(s.heard())![1]!;
    expect(show).toContain(line!.version!.slice(0, 12));
    await s.turn({ tool: 'shell', args: { command: show.replace('SKILL.md', 'run.sh') } });
    expect(s.its.lines().findLast((one) => one.kind === 'result')).toMatchObject({ ok: true, text: 'no-such-program' });
    // Told of once, though it stays so.
    expect(s.heard().match(/is back as it was/g)).toHaveLength(1);
  });

  it('the person\'s own is never touched, nor counted; one of the agent\'s they edited while a turn ran is theirs', async () => {
    const w = work();
    mkdirSync(w.folder, { recursive: true });
    writeFileSync(join(w.folder, 'SKILL.md'), '---\nname: tidy\ndescription: Mine.\n---\n');
    writeFileSync(join(w.folder, 'run.sh'), BROKEN);
    const s = w.session();
    for (let k = 0; k < 4; k += 1) await s.turn(w.run);
    expect(await skillsOnTrial(w.home, w.history())).toEqual([]);
    expect(w.script()).toBe(BROKEN);

    // The agent changes it: from then on it is the agent's; the person does, while a turn that only runs it is at work: theirs.
    const change = { tool: 'shell', args: { command: `echo '# more' >> '${join(w.folder, 'run.sh')}'` } };
    await s.turn(change);
    expect(await skillsOnTrial(w.home, w.history())).toHaveLength(1);
    const byHand = (): [] => (writeFileSync(join(w.folder, 'run.sh'), `${BROKEN}# mine\n`), []);
    await s.answers(() => [w.run], byHand);
    for (let k = 0; k < 4; k += 1) await s.turn(w.run);
    expect(readGrowth(w.home)).toEqual([]);
    expect(w.script()).toBe(`${BROKEN}# mine\n`);
    // Between two calls that write it: what they wrote is a version, and can be had again.
    await s.answers(() => [change], () => (byHand(), [change]));
    expect((await w.history().versions()).get('skills/tidy')!.map((one) => one.message.replace(s.its.id, 's'))).toEqual([
      'changes made in turn 11 of session s',
      'changes found during turn 11 of session s',
      'changes made in turn 11 of session s',
      'changes found after turn 6 of session s',
      'changes made in turn 5 of session s',
      'changes found before turn 1 of session s',
    ]);
  });

  it('paused by the person: how it goes is counted, and nothing is judged by it; set going again, it is', async () => {
    const w = work();
    keepGrowth(w.home, { kind: 'paused', at: '2026-12-01T09:00:00.000Z' });
    const s = w.session();
    await s.turn(...w.write(BROKEN));
    for (let k = 0; k < 4; k += 1) await s.turn(w.run);
    expect(inUse(w.home)).toEqual(['tidy']);
    expect(await skillsOnTrial(w.home, w.history())).toMatchObject([{ skill: 'tidy', used: { turns: 4 } }]);
    keepGrowth(w.home, { kind: 'going', at: '2026-12-02T09:00:00.000Z' });
    await s.turn();
    expect(inUse(w.home)).toEqual([]);
  });

  it('two sessions at once: their turns are counted together, and it is set aside once', async () => {
    const w = work();
    const [a, b] = [w.session(), w.session()];
    await a.turn(...w.write(BROKEN));
    await a.turn(w.run);
    await Promise.all([a.turn(w.run), b.turn(w.run)]);
    await Promise.all([a.turn(), b.turn()]);
    expect(asides(w.home)).toHaveLength(1);
    expect(new Set((asides(w.home)[0]!.against ?? []).map((one) => one.session)).size).toBe(2);
    // Each is told, as each had it.
    for (const one of [a, b]) expect(one.heard()).toContain('Your skill "tidy" was set aside');
  });

  it('closed in the middle and opened again: the count goes on, from the records', async () => {
    const w = work();
    const s = w.session();
    await s.turn(...w.write(BROKEN));
    await s.turn(w.run);
    await s.turn(w.run);
    await s.its.close();
    const again = w.session({ id: s.its.id });
    await again.turn(w.run);
    expect(inUse(w.home)).toEqual([]);
    await again.turn();
    expect(again.heard()).toContain('was set aside');
  });

  it('removed by the agent: the history has it, and the person puts it back whole', async () => {
    const w = work();
    const s = w.session();
    await s.turn(...w.write('echo fine\n'));
    await s.turn({ tool: 'shell', args: { command: `rm -r '${w.folder}'` } });
    expect(existsSync(w.folder)).toBe(false);
    const [gone, was] = (await w.history().versions()).get('skills/tidy')!;
    expect(gone).toMatchObject({ gone: true, message: `changes made in turn 2 of session ${s.its.id}` });
    await putBackVersion(w.home, w.history(), 'tidy', was!.id, now);
    expect(w.script()).toBe('echo fine\n');
    expect(inUse(w.home)).toEqual(['tidy']);
  });
});
