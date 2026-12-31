/** An earlier task done again in copies of its project, without a skill and with it: what the runs find there, what is kept of them, and what is not done again. A played model, real git. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real, type Confinement, type Places } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { listSessions, openHome, readRecord, sessionFolder, type Home } from '@sccode/home/store';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { asItWas, runsOf, takeAwayLeft } from './asitwas.ts';
import { openDigests } from './digest.ts';
import { cameOf, fingerprintOf, redone } from './redo.ts';
import { repositories } from './repository.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell, until as came } from './testing.ts';

// Each run lays a copy out with git and starts a shell for every step.
vi.setConfig({ testTimeout: atLeast(60_000) });

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 100, out: 10 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (command: string): Answer => said('', [{ tool: 'shell', args: { command } }]);

/** Passes once `ready` stands there, and says something else when it does not. */
const GRADLEW = '#!/bin/sh\nif [ -f ready ]; then echo "3 passed"; exit 0; fi\necho "cannot read config: permission denied" >&2\nexit 1\n';
const TASK = 'Add a line to notes.txt and run the tests.';

const textOf = (request: Request): string => request.messages.flatMap((message) => message.parts.map((part) => (part.type === 'text' ? part.text : ''))).join('\n');
const toldOf = (request: Request): string => JSON.stringify({ ...request, messages: [] });
/** Where the skills of the home a request was made in are, and whether one is told of. */
const skillsAt = (request: Request): string => /In ([^"]*?skills) \(/.exec(toldOf(request))![1]!.replaceAll('\\\\', '\\');
const tells = (request: Request, name: string): boolean => new RegExp(`\\b${name}\\b`).test(toldOf(request));

/** What the played model does in the task, by the step it is at and the skills it is told of. */
type Way = (step: number, request: Request) => Answer | Failure;
const theHardWay: Way = (step) => [shell('echo more >> notes.txt; ./gradlew test'), shell('./gradlew test'), shell('cat gradlew'), shell(': > ready; ./gradlew test')][step] ?? said('Done: 3 passed.');
const opens = (name: string, then: readonly string[]): Way => (step, request) => (step === 0 ? shell(`cat '${skillsAt(request)}/${name}/SKILL.md'`) : then[step - 1] === undefined ? said('Done.') : shell(then[step - 1]!));

const skill = (at: string, name: string, says: string): string => {
  mkdirSync(join(at, name), { recursive: true });
  writeFileSync(join(at, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${says}\n---\n\n# ${name}\n\n${says}\n`);
  return join(at, name);
};

/** A person's session that did the task, and another that asks for it to be done again. */
async function setup(ways: Readonly<Record<string, Way>> = {}, more: { readonly words?: string; readonly before?: (home: Home, project: string) => void; readonly without?: Way; readonly asking?: Partial<SessionSetup> } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-redo-')));
  made.push(root);
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  writeFileSync(join(project, 'gradlew'), GRADLEW, { mode: 0o755 });
  writeFileSync(join(project, 'notes.txt'), 'first\n');
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  more.before?.(home, project);
  const requests: Request[] = [];
  let ask: Answer[] = [];
  const model: Model = {
    async ask(request, signal) {
      requests.push(request);
      if (!textOf({ ...request, messages: request.messages.slice(0, 1) }).includes('notes.txt')) return ask.shift() ?? said('Nothing more.');
      const step = request.messages.filter((message) => message.role === 'tool').length;
      const way = Object.entries(ways).find(([name]) => tells(request, name))?.[1] ?? more.without ?? theHardWay;
      signal.throwIfAborted();
      return way(step, request);
    },
  };
  const opening = { home, project, model, modelName: 'played', confinement: notShutIn, shell: posixShell, env, timeZone: 'UTC' };
  const before = openSession(opening);
  open.push(before);
  expect(await before.send(more.words ?? TASK)).toEqual({ reason: 'done' });
  await before.close();
  const asks = openSession({ ...opening, ...more.asking });
  open.push(asks);
  /** Has the asking session call it; gives what the call printed. */
  const redo = async (args: Record<string, unknown>): Promise<string> => {
    ask = [shell(`sccode call growth.redo '${JSON.stringify({ session: before.id, turn: 1, ...args })}'`), said('Seen.')];
    await asks.send('Try it.');
    return asks.lines().flatMap((line) => (line.kind === 'result' ? [line.text ?? ''] : [])).at(-1)!;
  };
  return { root, home, project, git, before, asks, requests, redo };
}

describe('a task done again', () => {
  it('without a skill and with it, each time in the project as it stood; the skill that shortens the way is found better', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const good = skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.');
    const { home, project, asks, before, redo, git, requests } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) });
    const stood = [readFileSync(join(project, 'notes.txt'), 'utf8'), git('status', '--porcelain')];
    const text = await redo({ with: good, times: 2 });

    expect(text).toContain('without: 4 steps (2 failed), 1k tokens');
    expect(text).toMatch(/with open-gate: 2 steps \(0 failed\).*tests passed, opened;/);
    expect(text).toMatch(/\n {2}better: /);
    // The project is as it was, and the copies are gone.
    expect([readFileSync(join(project, 'notes.txt'), 'utf8'), git('status', '--porcelain')]).toEqual(stood);
    expect(readdirSync(join(home.root, 'copies'))).toEqual([]);

    // Kept, for these contents and no others.
    const [line, ...none] = redone(home, fingerprintOf(good));
    expect(none).toEqual([]);
    expect(line).toMatchObject({ skill: { name: 'open-gate' }, model: 'played', by: asks.id, task: { session: before.id, turn: 1, came: 'better', words: TASK } });
    expect(line!.task.without.map((run) => [run.steps, run.failed, run.tests])).toEqual([[4, 2, 'passed'], [4, 2, 'passed']]);
    expect(line!.task.with.map((run) => [run.steps, run.failed, run.tests])).toEqual([[2, 0, 'passed'], [2, 0, 'passed']]);
    expect(cameOf(home, fingerprintOf(good))).toBe('better');
    writeFileSync(join(good, 'SKILL.md'), 'other');
    expect(redone(home, fingerprintOf(good))).toEqual([]);

    // Sessions of the asking one's: no session of the person's, their spending with its own.
    expect(listSessions(home).sort()).toEqual([before.id, asks.id].sort());
    const runs = runsOf(home, asks.id);
    expect(listSessions(runs).sort()).toEqual([...line!.runs.without, ...line!.runs.with].sort());
    const record = readRecord(sessionFolder(runs, line!.runs.with[0]!)).lines;
    expect(record[0]).toMatchObject({ kind: 'session', again: { session: before.id, turn: 1, with: line!.skill.fingerprint } });
    expect(check(record).broken).toEqual([]);
    const digests = openDigests(home, 'UTC');
    await digests.sweep();
    expect(digests.all().filter((digest) => digest.lead?.session === asks.id && digest.side === true)).toHaveLength(4);
    const runTokens = 2 * (5 + 3) * 110;
    expect(asks.spent()).toMatchObject({ all: runTokens + 2 * 110, beside: runTokens });

    // Told by its name among the skills, never pasted into the words.
    const runs2 = requests.filter((request) => tells(request, 'open-gate'));
    expect(runs2).toHaveLength(2 * 3);
    expect(runs2[0]!.messages.filter((message) => message.role === 'user').map((message) => JSON.stringify(message)).join()).not.toContain('open-gate');
  });

  it('several skills against the same runs without: one that leads astray is worse, one never opened tells no difference', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const { home, redo, requests } = await setup({ 'old-way': opens('old-way', ['./gradlew test', 'chmod 644 gradlew; sh gradlew test', './gradlew test']) });
    const [bad, idle] = [skill(drafts, 'old-way', 'When tests cannot read the config, change its permissions.'), skill(drafts, 'poems', 'How to write a poem.')];
    const before = requests.length;
    const text = await redo({ with: [bad, idle], times: 1 });
    expect(text).toMatch(/with old-way: .*\n {2}worse: /);
    expect(text).toMatch(/with poems: .*not opened\n {2}same: /);
    expect([redone(home, fingerprintOf(bad)), redone(home, fingerprintOf(idle))].map(([line]) => [line!.task.came, line!.task.other])).toEqual([['worse', undefined], ['same', true]]);
    // One run without serves both: 5 questions, then 5 and 5, and two of the session that asked.
    expect(requests.length - before).toBe(5 + 5 + 5 + 2);
  });

  it('a session that learns has it done though it is read-only itself; its runs have no page, and their commands no network', async () => {
    for (const working of [true, false]) {
      const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
      made.push(drafts);
      const good = skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.');
      const tables: Places[] = [];
      const confinement: Confinement = { ...notShutIn, ...(working ? { kind: 'seatbelt', working, offline: true } : {}), wrap: (argv, places) => (tables.push(places), [...argv]) };
      const { home, redo, requests } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) }, { asking: { learning: { web: false, pages: { opened: false } }, mode: 'read-only', confinement } });
      const text = await redo({ with: good, times: 1 });
      expect([working, text]).toEqual([working, expect.stringMatching(/\n {2}better: /)]);
      expect(redone(home, fingerprintOf(good))).toHaveLength(1);
      const runs = requests.filter((request) => tells(request, 'open-gate'));
      expect(runs.length).toBeGreaterThan(0);
      for (const request of runs) expect(toldOf(request)).not.toMatch(/\b(?:web\.fetch|web\.search|browser\.open)\b/);
      if (working) expect(tables.length > 0 && tables.every((places) => places.offline === 'here')).toBe(true);
    }
  });

  it('the service gives out halfway: what was done by then is compared and kept, and the rest is said', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    let gone = false;
    const { home, redo } = await setup({
      'open-gate': (step, request) => opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test'])(step, request),
      poems: () => ((gone = true), { failure: 'other', message: 'no credit left' }),
    }, { without: (step, request) => (gone ? { failure: 'other', message: 'no credit left' } : theHardWay(step, request)) });
    const [good, idle] = [skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.'), skill(drafts, 'poems', 'How to write a poem.')];
    const text = await redo({ with: [good, idle], times: 2 });
    expect(text).toMatch(/with open-gate: 2 steps.*\n {2}better: /);
    expect(text).toMatch(/with poems: no run\n {2}not compared/);
    expect(text).toContain('the model service failed in 2 runs, and no more were done: no credit left');
    expect(redone(home).map((line) => [line.skill.name, line.task.came])).toEqual([['open-gate', 'better']]);
  });

  it('a run has what is known now, and neither the sessions that were nor a skill of the same name', async () => {
    const seen: string[] = [];
    const { home, project, redo } = await setup(
      { 'open-gate': (step, request) => (step === 0 ? (seen.push(toldOf(request)), shell(`cat '${skillsAt(request)}/open-gate/SKILL.md'; ls '${join(skillsAt(request), '..', 'sessions')}'; pwd`)) : (seen.push(JSON.stringify(request.messages)), said('Done.'))) },
      {
        before: (home, project) => {
          skill(home.skills, 'open-gate', 'An older one.');
          skill(home.skills, 'greeting', 'How the person is greeted.');
          writeFileSync(join(home.notes, 'person.md'), `- Likes short answers; works in ${project}.\n`);
          writeFileSync(join(home.root, 'rules.json'), JSON.stringify({ rules: [{ allow: 'run', command: 'git push' }, { deny: 'run', command: 'rm' }] }));
        },
      },
    );
    const text = await redo({ with: skill(mkdtempSync(join(made[0]!, 'draft-')), 'open-gate', 'The new one.'), times: 1 });
    expect(text).toContain('with open-gate');
    // The first session of the task was told of the older one, too.
    const run = seen.filter((one) => one.includes('The new one.'));
    expect(run.length).toBeGreaterThan(1);
    expect(run[0]).toContain('How the person is greeted.');
    expect(run[0]).toContain('Likes short answers');
    expect(run.join('\n')).not.toContain('An older one.');
    expect(run.join('\n')).not.toContain(JSON.stringify(project).slice(1, -1) + '.');
    expect(run.join('\n')).toContain('redo-');
    expect(existsSync(join(home.skills, 'open-gate', 'SKILL.md'))).toBe(true);
  });

  it('what reaches beyond this computer is refused there, asks no one, and is said', async () => {
    const asked = vi.fn(async () => true);
    let at = '';
    const push = (step: number): Answer => [shell('git push origin main'), said('', [{ tool: 'write', args: { path: at === '' ? 'draft.md' : join(at, '..', '.sccode', 'skills', 'mine', 'SKILL.md'), content: 'x' } }]), shell(`cat '${at}/notes.txt'`), shell('./gradlew test')][step] ?? said('Done.');
    const { redo, asks, project, home } = await setup({}, { without: push, asking: { ask: asked } });
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    at = project;
    const text = await redo({ with: skill(drafts, 'poems', 'How to write a poem.'), times: 1 });
    expect(text).toContain('a run without named the project itself');
    expect(text).toContain('refused in the copies, so not done again: git push origin main | ');
    // The home of the person's, its skills folder too, is as shut to it as its own notes are.
    expect(existsSync(join(home.skills, 'mine', 'SKILL.md'))).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(asks.lines().some((line) => line.kind === 'gate' && !line.allow)).toBe(false);
  });

  it('ended with the session that asked: nothing is compared, nothing is left, what it cost is kept', async () => {
    let let1 = (): void => undefined;
    const begun = new Promise<void>((done) => (let1 = done));
    let slow = false;
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const poems = skill(drafts, 'poems', 'How to write a poem.');
    const { home, asks, redo } = await setup({}, { without: (step, request) => (slow && step === 1 ? (let1(), shell('sleep 60')) : theHardWay(step, request)) });
    slow = true;
    const over = redo({ with: poems, times: 1 });
    await Promise.race([begun, over.then((text) => Promise.reject(new Error(text)))]);
    asks.stop();
    await over;
    expect(await came(() => readdirSync(join(home.root, 'copies')).length === 0)).toBe(true);
    expect(redone(home)).toEqual([]);
    expect(listSessions(runsOf(home, asks.id))).toHaveLength(1);
    expect(asks.spent().all).toBeGreaterThanOrEqual(3 * 110);
  });

  it('gone on with in the background past the time a command has, it is told once over; closing ends it too', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const poems = skill(drafts, 'poems', 'How to write a poem.');
    let slow = false;
    const { home, asks, redo } = await setup({}, { without: (step, request) => (slow && step === 1 ? shell('sleep 60') : theHardWay(step, request)), asking: { defaultTimeout: 1 } });
    await redo({ with: poems, times: 1 });
    expect(await came(() => redone(home).length === 1, 30_000)).toBe(true);
    const told = (): boolean => asks.lines().some((line) => line.kind === 'said' && line.who === 'app' && line.text?.includes('growth.redo') === true);
    expect(await came(told)).toBe(true);
    slow = true;
    await redo({ with: poems, times: 1 });
    const began = Date.now();
    await asks.close();
    expect(Date.now() - began).toBeLessThan(20_000);
    expect([redone(home).length, readdirSync(join(home.root, 'copies'))]).toEqual([1, []]);
  });

  it('what cannot be done again is said, and not tried', async () => {
    const { home, before, asks, redo, requests } = await setup();
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const poems = skill(drafts, 'poems', 'How to write a poem.');
    const questions = requests.length;
    expect(await redo({ session: 'none', with: poems })).toContain('there is no session none');
    expect(await redo({ turn: 7, with: poems })).toContain('was not begun by the person');
    expect(await redo({ with: join(drafts, 'nothing') })).toContain('there is no SKILL.md');
    expect(await redo({ with: poems, times: 9 })).toContain('times is 1 to 3');
    rmSync(join(sessionFolder(home, before.id).dir, 'snapshots'), { recursive: true });
    expect(await redo({ with: poems })).toContain('there is no snapshot of the project as that turn began');
    // Only the asking session's own questions, two each time.
    expect(requests.length - questions).toBe(5 * 2);
    expect([redone(home), existsSync(runsOf(home, asks.id).sessions)]).toEqual([[], false]);
  });

  it('a program that died at it leaves nothing but the record, which the next one brings home', async () => {
    const { home, project, asks } = await setup();
    const { run } = repositories({ env: async () => process.env });
    const snapshots = join(home.sessions, listSessions(home).find((id) => id !== asks.id)!, 'snapshots');
    const copy = await asItWas({ home, run, project, at: new Date().toISOString(), store: snapshots, tree: 'none', asks: asks.id });
    const its = openHome(join(copy.place, 'home'), '');
    mkdirSync(join(its.sessions, 'r1'), { recursive: true });
    writeFileSync(join(its.sessions, 'r1', 'records.jsonl'), '');
    await takeAwayLeft(home);
    expect(existsSync(copy.place)).toBe(true);
    writeFileSync(join(copy.place, 'held.json'), JSON.stringify({ pid: 2 ** 22 + 1, asks: asks.id }));
    await takeAwayLeft(home);
    expect([existsSync(copy.place), existsSync(join(runsOf(home, asks.id).sessions, 'r1', 'records.jsonl'))]).toEqual([false, true]);
  });
});

describe('a skill by its contents', () => {
  it('is the same wherever it lies and whatever was made beside it by running it, and another once a byte or a name differs', () => {
    const at = mkdtempSync(join(tmpdir(), 'sccode-print-'));
    made.push(at);
    const [one, two] = [skill(join(at, 'a'), 'poems', 'How to write.'), skill(join(at, 'b'), 'poems', 'How to write.')];
    expect(fingerprintOf(one)).toBe(fingerprintOf(two));
    mkdirSync(join(two, '__pycache__'));
    writeFileSync(join(two, '__pycache__', 'x.pyc'), 'x');
    expect(fingerprintOf(one)).toBe(fingerprintOf(two));
    writeFileSync(join(two, 'more.md'), '');
    expect(fingerprintOf(one)).not.toBe(fingerprintOf(two));
  });
});
