/** An earlier task done again in copies of its project, without a skill and with it: what the runs find there, what is kept of them, and what is not done again. A played model, real git. */

import { execFileSync } from 'node:child_process';
import fs, { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { real, type Confinement, type Places } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { listSessions, openHistory, openHome, readRecord, sessionFolder, type Home } from '@sccode/home/store';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { asItWas, homeFor, homesIn, runsOf, takeAwayLeft } from './asitwas.ts';
import { openDigests } from './digest.ts';
import { file as foldersFile } from './foldersknown.ts';
import { proofOf } from './proof.ts';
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
/** Asked in the task, by whoever does it: the asking session only quotes it. */
const doesIt = (request: Request): boolean => textOf({ ...request, messages: request.messages.slice(0, 1) }).includes('notes.txt');
const toldOf = (request: Request): string => JSON.stringify({ ...request, messages: [] });
/** Where the skills of the home a request was made in are, and whether one is told of. */
const skillsAt = (request: Request): string => /In ([^"]*?skills) \(/.exec(toldOf(request))![1]!.replaceAll('\\\\', '\\');
const tells = (request: Request, name: string): boolean => new RegExp(`\\b${name}\\b`).test(toldOf(request));

/** What the played model does in the task, by the step it is at and the skills it is told of. */
type Way = (step: number, request: Request) => Answer | Failure;
const theHardWay: Way = (step) => [shell('echo more >> notes.txt; ./gradlew test'), shell('./gradlew test'), shell('cat gradlew'), shell(': > ready; ./gradlew test')][step] ?? said('Done: 3 passed.');
const opens = (name: string, then: readonly string[]): Way => (step, request) => (step === 0 ? shell(`cat '${skillsAt(request)}/${name}/SKILL.md'`) : then[step - 1] === undefined ? said('Done.') : shell(then[step - 1]!));

/** `of`: the project it is for alone. */
const skill = (at: string, name: string, says: string, of?: string): string => {
  mkdirSync(join(at, name), { recursive: true });
  writeFileSync(join(at, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${says}\n${of === undefined ? '' : `project: ${of}\n`}---\n\n# ${name}\n\n${says}\n`);
  return join(at, name);
};

/** A person's session that did the task, and another that asks for it to be done again; `then`: done between the two, and gives where that one is; `called`: the project's folder. */
async function setup(ways: Readonly<Record<string, Way>> = {}, more: { readonly called?: string; readonly words?: (project: string) => string; readonly before?: (home: Home, project: string) => void; readonly then?: (project: string) => string; readonly without?: Way; readonly asking?: Partial<SessionSetup> } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-redo-')));
  made.push(root);
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, more.called ?? 'project');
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
      if (!doesIt(request)) return ask.shift() ?? said('Nothing more.');
      const step = request.messages.filter((message) => message.role === 'tool').length;
      const way = Object.entries(ways).find(([name]) => tells(request, name))?.[1] ?? more.without ?? theHardWay;
      signal.throwIfAborted();
      return way(step, request);
    },
  };
  const opening = { home, project, model, modelName: 'played', confinement: notShutIn, shell: posixShell, env, timeZone: 'UTC' };
  const before = openSession(opening);
  open.push(before);
  expect(await before.send(more.words?.(project) ?? TASK)).toEqual({ reason: 'done' });
  await before.close();
  const asks = openSession({ ...opening, project: more.then?.(project) ?? project, ...more.asking });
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
    const text = await redo({ with: [bad, idle], times: 2 });
    expect(text).toMatch(/with old-way: .*\n {2}worse: /);
    expect(text).toMatch(/with poems: .*not opened\n {2}same: /);
    expect([redone(home, fingerprintOf(bad)), redone(home, fingerprintOf(idle))].map(([line]) => [line!.task.came, line!.task.other])).toEqual([['worse', undefined], ['same', true]]);
    // The runs without serve both: 5 questions, then 5 and 5, twice, and two of the session that asked.
    expect(requests.length - before).toBe(2 * (5 + 5 + 5) + 2);
  });

  it('once a side, it is not judged, and kept as such: neither for the skill nor against it', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const { home, redo } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']), 'old-way': opens('old-way', ['./gradlew test', 'chmod 644 gradlew; sh gradlew test', './gradlew test']) });
    const [good, bad] = [skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.'), skill(drafts, 'old-way', 'When tests cannot read the config, change its permissions.')];
    const text = await redo({ with: [good, bad], times: 1 });
    expect(text).toMatch(/with open-gate: 2 steps .*, opened\n {2}not judged: one run a side\n/);
    expect(text).toMatch(/with old-way: .*, opened\n {2}not judged: one run a side/);
    expect(redone(home).map((line) => [line.skill.name, line.task.came, line.why, line.task.with.length])).toEqual([['open-gate', 'same', ['not judged: one run a side'], 1], ['old-way', 'same', ['not judged: one run a side'], 1]]);
    expect([cameOf(home, fingerprintOf(good)), cameOf(home, fingerprintOf(bad))]).toEqual(['same', 'same']);
  });

  it('a session that learns has it done though it is read-only itself; its runs have no page, and their commands no network', async () => {
    for (const working of [true, false]) {
      const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
      made.push(drafts);
      const good = skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.');
      const tables: Places[] = [];
      const confinement: Confinement = { ...notShutIn, ...(working ? { kind: 'seatbelt', working, offline: true } : {}), wrap: (argv, places) => (tables.push(places), [...argv]) };
      const { home, redo, requests } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) }, { asking: { learning: { by: 'app', web: false, pages: { opened: false } }, mode: 'read-only', confinement } });
      const text = await redo({ with: good, times: 2 });
      expect([working, text]).toEqual([working, expect.stringMatching(/\n {2}better: /)]);
      expect(redone(home, fingerprintOf(good))).toHaveLength(1);
      const runs = requests.filter((request) => tells(request, 'open-gate'));
      expect(runs.length).toBeGreaterThan(0);
      for (const request of runs) expect(toldOf(request)).not.toMatch(/\b(?:web\.fetch|web\.search|browser\.open)\b/);
      if (working) expect(tables.length > 0 && tables.every((places) => places.offline === 'here')).toBe(true);
    }
  });

  it('a task said to be unrelated can only count against a skill, however much shorter it got', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const good = skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.');
    const { home, redo } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) });
    const text = await redo({ with: good, times: 2, unrelated: true });
    expect(text).toMatch(/opened\n {2}same: .*so less is no gain/);
    expect(redone(home).map((line) => [line.task.came, line.task.other])).toEqual([['same', true]]);
    expect(cameOf(home, fingerprintOf(good))).toBe('same');
  });

  it('the service gives out halfway: what was done by then is compared and kept, and the rest is said', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    // The task as it was first done; then without, open-gate, poems, and the other way about.
    let run = 0;
    const until = (way: Way): Way => (step, request) => {
      if (step === 0) run += 1;
      return run === 4 || run === 8 ? { failure: 'other', message: 'no credit left' } : way(step, request);
    };
    const { home, redo } = await setup({ 'open-gate': until(opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test'])), poems: until(theHardWay) }, { without: until(theHardWay) });
    const [good, idle] = [skill(drafts, 'open-gate', 'Tests of this project pass only once the file ready exists.'), skill(drafts, 'poems', 'How to write a poem.')];
    const text = await redo({ with: [good, idle], times: 3 });
    expect(text).toMatch(/with open-gate: 2 steps.*\n {2}better: /);
    expect(text).toMatch(/with poems: .*, not opened\n {2}not judged: 2 runs without it and 1 with it/);
    expect(text).toContain('the model service failed in 2 runs, and no more were done: no credit left');
    expect(redone(home).map((line) => [line.skill.name, line.task.came])).toEqual([['open-gate', 'better'], ['poems', 'same']]);
  });

  it('another model chosen in the session meanwhile: all runs have the one it was at, and that one is named', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'sccode-draft-'));
    made.push(drafts);
    const others: Request[] = [];
    const other: Model = { ask: async (request) => (others.push(request), said('Nothing more.')) };
    let asking: Session | undefined;
    const { home, asks, redo } = await setup({}, {
      without: (step, request) => {
        // In the first run of all: chosen as the person does it, while the session's own turn is at work.
        if (step === 1) asking?.setModel(other, 'another');
        return theHardWay(step, request);
      },
    });
    asking = asks;
    await redo({ with: skill(drafts, 'poems', 'How to write a poem.'), times: 2 });
    const [line] = redone(home);
    expect(line).toMatchObject({ model: 'played', task: { without: [{ steps: 4 }, { steps: 4 }], with: [{ steps: 4 }, { steps: 4 }] } });
    expect([others.length > 0, others.some(doesIt)]).toEqual([true, false]);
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

  it('to a run the copy is the project: a skill for that one alone is told of there, by whatever path it names it, and one for another is not', async () => {
    const paths = { before: '', link: '' };
    const { root, home, project, redo, requests } = await setup(
      { 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) },
      {
        before: (home, project) => {
          const root = join(project, '..');
          paths.link = join(root, 'link');
          symlinkSync(project, paths.link, 'junction');
          // Where it was before it was moved, as a home knows it.
          paths.before = join(root, 'earlier', 'shop');
          writeFileSync(foldersFile(home), JSON.stringify({ [project]: { is: '1 1', was: [paths.before] } }));
          for (const [name, of] of [['of-its-path', project], ['of-its-link', paths.link], ['of-its-former', paths.before], ['of-its-name', 'project']] as const) skill(home.skills, name, `How ${name} is done.`, of);
          skill(home.skills, 'of-another', 'How that is done.', join(root, 'other'));
        },
      },
    );
    for (const [n, of] of [project, paths.link, paths.before].entries()) {
      const from = requests.length;
      const text = await redo({ with: skill(join(root, 'drafts', String(n)), 'open-gate', 'Tests of this project pass only once the file ready exists.', of), times: 1 });
      expect([of, text]).toEqual([of, expect.stringMatching(/with open-gate: 2 steps .*, opened\n/)]);
      const runs = requests.slice(from).filter((request) => doesIt(request));
      for (const side of [true, false]) {
        const its = runs.filter((request) => tells(request, 'open-gate') === side);
        expect(its.length).toBeGreaterThan(0);
        for (const request of its) expect(['of-its-path', 'of-its-link', 'of-its-former', 'of-its-name', 'of-another'].filter((name) => tells(request, name))).toEqual(['of-its-path', 'of-its-link', 'of-its-former', 'of-its-name']);
      }
    }
    expect(redone(home)).toHaveLength(3);
  });

  it('a project renamed since: done again as it is known now, and by whatever path it is named, the copy is meant; a folder beside it is not', async () => {
    let now = '';
    const { home, project, asks, redo, requests } = await setup(
      { 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) },
      {
        words: (project) => `Add a line to ${project}/notes.txt and run the tests in ${project}. The one in ${project}-old, and ${project}.bak, stay.`,
        before: (home, project) => writeFileSync(join(home.notes, 'person.md'), `- Works in ${project}-2/web, once in ${project}.\n`),
        then: (project) => (renameSync(project, `${project}-2`), (now = `${project}-2`)),
      },
    );
    const given = skill(join(project, '..', 'drafts'), 'open-gate', 'Tests of this project pass only once the file ready exists.', project);
    expect(await redo({ with: given, times: 2 })).toContain(`Not done again: ${project} is not there any more.`);
    writeFileSync(foldersFile(home), JSON.stringify({ [now]: { is: '1 1', was: [project] } }));
    const stood = readFileSync(join(now, 'notes.txt'), 'utf8');
    const from = requests.length;
    const text = await redo({ with: given, times: 2 });
    expect(text).toMatch(/with open-gate: 2 steps .*, opened\n {2}better: /);
    expect(text).not.toContain('named the project itself');
    expect(redone(home).map((line) => [line.task.came, line.by])).toEqual([['better', asks.id]]);
    const runs = requests.slice(from).filter(doesIt);
    expect(runs.length).toBeGreaterThan(0);
    for (const request of runs) {
      const copy = /Add a line to (.*)[\\/]notes\.txt/.exec(textOf(request))![1]!;
      expect(copy).toMatch(/redo-[0-9a-f]{8}[\\/]project-2$/);
      expect(textOf(request)).toContain(`run the tests in ${copy}. The one in ${project}-old, and ${project}.bak, stay.`);
      expect(toldOf(request)).toContain(JSON.stringify(`- Works in ${copy}/web, once in ${copy}.`).slice(1, -1));
    }
    expect([readFileSync(join(now, 'notes.txt'), 'utf8'), existsSync(project)]).toEqual([stood, false]);
  });

  it.each(['home', 'home-2', 'index', 'tried'])('a project whose folder is called %s, as something beside a copy may be: it is there whole, and nothing in it is taken for a record of a run', async (called) => {
    const { root, home, asks, redo } = await setup({}, { called, before: (_, project) => (mkdirSync(join(project, 'sessions', 'mine'), { recursive: true }), writeFileSync(join(project, 'sessions', 'mine', 'one.txt'), 'x')) });
    const text = await redo({ with: skill(join(root, 'drafts'), 'poems', 'How to write a poem.'), times: 1 });
    expect(text).toMatch(/\nwithout: 4 steps \(2 failed\).*tests passed\n/);
    const runs = runsOf(home, asks.id);
    expect([listSessions(runs).length, readdirSync(runs.sessions).length, readdirSync(join(home.root, 'copies'))]).toEqual([2, 2, []]);
  });

  it('tried from a folder called as that of another skill of the home: each has its own files, and all runs have the other alike', async () => {
    /** A skill that goes by another name than its folder. */
    const under = (at: string, folder: string, name: string): string => {
      const its = skill(at, folder, `How ${name} is done.`);
      writeFileSync(join(its, 'SKILL.md'), `---\nname: ${name}\ndescription: How ${name} is done.\n---\n`);
      writeFileSync(join(its, `${name}.sh`), `echo ${name}\n`);
      return its;
    };
    let looks = false;
    /** What lies in the folders of skills, by run: the first line it was told of each is its own name. */
    const there: string[][] = [];
    const lists: Way = (step, request) => {
      if (step === 0) return shell(`cd '${skillsAt(request)}' && ls -d */*.sh */*/*.sh`);
      there.push([tells(request, 'open-gate') ? 'open-gate' : tells(request, 'poems') ? 'poems' : 'none', ...(textOf(request).match(/^[\w./-]+\.sh$/gm) ?? []).sort()]);
      return said('Done.');
    };
    const { root, redo, requests } = await setup(
      { 'open-gate': lists, poems: lists },
      {
        before: (home) => {
          under(home.skills, 'release', 'ship');
          // Several in one folder, called as the other that is tried but for its case.
          under(join(home.skills, 'Kit'), 'inner', 'inner');
        },
        without: (step, request) => (looks ? lists(step, request) : theHardWay(step, request)),
      },
    );
    looks = true;
    const from = requests.length;
    await redo({ with: [under(join(root, 'one'), 'release', 'open-gate'), under(join(root, 'two'), 'kit', 'poems')], times: 1 });
    for (const request of requests.slice(from).filter(doesIt)) expect(['ship', 'inner'].filter((name) => tells(request, name))).toEqual(['ship', 'inner']);
    const others = ['other-Kit/inner/inner.sh', 'other-release/ship.sh'].map((one) => (['linux'].includes(process.platform) ? one.replace('other-Kit', 'Kit') : one));
    expect(there).toEqual([['none', ...others], ['open-gate', ...[...others, 'release/open-gate.sh'].sort()], ['poems', ...[...others, 'kit/poems.sh'].sort()]]);
  });

  it.each([['open-gate', 'open-gate-of-old'], ['发布', '发布前检查']])('%s, where the runs opened %s: another skill whose folder begins with the same name is not the one that is tried', async (tried, other) => {
    const { root, home, redo } = await setup({}, { before: (home) => void skill(home.skills, other, 'How the gate was opened once.'), without: opens(other, ['./gradlew test']) });
    const given = skill(join(root, 'drafts'), tried, 'Tests of this project pass only once the file ready exists.');
    expect(await redo({ with: given, times: 1 })).toContain('tests failed, not opened\n');
    expect(redone(home, fingerprintOf(given))[0]!.task.other).toBe(true);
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
    // Longer than that time by itself, however fast the computer is.
    const { home, asks, redo } = await setup({}, { without: (step, request) => (step === 1 ? shell(slow ? 'sleep 60' : 'sleep 1.5; ./gradlew test') : theHardWay(step, request)), asking: { defaultTimeout: 1 } });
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

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('what cannot be read in the project does not stop it: it is not there, and named once, however many there are and whenever', async () => {
    const all = Array.from({ length: 10 }, (_, n) => `data/${String(n)}`);
    let project = '';
    let runs = 0;
    const { root, redo } = await setup({ poems: (step, request) => (step === 0 && (runs += 1) === 1 && chmodSync(join(project, all[9]!), 0o000), theHardWay(step, request)) }, {
      before: (_, at) => {
        project = at;
        writeFileSync(join(at, '.gitignore'), 'data/\n');
        mkdirSync(join(at, 'data'));
        for (const [n, path] of all.entries()) writeFileSync(join(at, path), 'x', { mode: n < 9 ? 0o000 : 0o600 });
      },
    });
    const text = await redo({ with: skill(join(root, 'drafts'), 'poems', 'How to write a poem.'), times: 2 });
    expect(text).toContain('tests passed in 2 of 2 without it, in 2 of 2 with it');
    expect(text.split('\n').filter((line) => line.includes('could not be copied'))).toEqual([`could not be copied, not there (10): ${all.slice(0, 8).join(', ')}, and 2 more`]);
  });

  it('a program that died at it leaves nothing but the record, which the next one brings home', async () => {
    const { home, project, asks } = await setup();
    const { run } = repositories({ env: async () => process.env });
    const snapshots = join(home.sessions, listSessions(home).find((id) => id !== asks.id)!, 'snapshots');
    const copy = await asItWas({ home, run, project, at: new Date().toISOString(), store: snapshots, tree: 'none', asks: asks.id });
    const its = openHome(await homeFor(copy.place, home, asks.id), '');
    mkdirSync(join(its.sessions, 'r1'), { recursive: true });
    writeFileSync(join(its.sessions, 'r1', 'records.jsonl'), '');
    await takeAwayLeft(home);
    expect(existsSync(copy.place)).toBe(true);
    writeFileSync(join(copy.place, 'held.json'), JSON.stringify({ pid: 2 ** 22 + 1, asks: asks.id }));
    await takeAwayLeft(home);
    expect([existsSync(copy.place), existsSync(join(runsOf(home, asks.id).sessions, 'r1', 'records.jsonl'))]).toEqual([false, true]);
  });
});

describe('the time a run may take', () => {
  /**
   * A computer that sleeps when told to, and is awake as long as told to. The clock on the wall goes on while it sleeps;
   * timers do on some systems (`goOn`), and those whose time came go off as it wakes, each once.
   */
  const computer = (goOn: boolean) => {
    const { setTimeout: after, setInterval: every, clearTimeout: clear } = globalThis;
    const set = new Map<unknown, { left: number; readonly each?: number; readonly go: () => void }>();
    const wall = Date.now.bind(Date);
    let ahead = 0;
    // Short ones are the test's own matter, and that of the commands.
    const long = (ms = 0): boolean => ms >= 20_000;
    vi.spyOn(Date, 'now').mockImplementation(() => wall() + ahead);
    vi.stubGlobal('setTimeout', Object.assign((go: (...all: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
      const timer = after(go, ms, ...rest);
      if (long(ms)) set.set(timer, { left: ms!, go: () => (clear(timer), set.delete(timer), go(...rest)) });
      return timer;
    }, after));
    vi.stubGlobal('setInterval', (go: () => void, ms?: number) => {
      const timer = every(go, ms);
      if (long(ms)) set.set(timer, { left: ms!, each: ms!, go });
      return timer;
    });
    for (const name of ['clearTimeout', 'clearInterval'] as const) vi.stubGlobal(name, (timer: NodeJS.Timeout | undefined) => (set.delete(timer), clear(timer)));
    const goes = (ms: number): void => {
      for (const [timer, one] of [...set]) if (set.has(timer) && (one.left -= ms) <= 0) (one.left = one.each ?? 0), one.go();
    };
    return {
      sleeps(ms: number): void {
        ahead += ms;
        if (goOn) goes(ms);
      },
      isAwake(ms: number): void {
        for (let left = ms; left > 0; left -= 10_000) (ahead += 10_000), goes(10_000);
      },
    };
  };
  afterEach(() => void (vi.unstubAllGlobals(), vi.restoreAllMocks()));
  /** A skill whose way leaves a command at work, and runs the tests in the turn that begins by itself once that ended; `last`: before the first turn ends. */
  const leaves = (last: () => void): Way => (step, request) => {
    if (step === 0) return shell(`cat '${skillsAt(request)}/open-gate/SKILL.md'`);
    if (step === 1) return said('', [{ tool: 'shell', args: { command: 'echo more >> notes.txt; until [ -e go ]; do sleep 0.1; done; : > ready', background: true, wake: true } }]);
    if (textOf(request).includes('3 passed')) return said('Done.');
    if (request.messages.at(-1)!.role !== 'tool') return shell('./gradlew test');
    const project = join(skillsAt(request), '..', '..', 'project');
    setTimeout(() => existsSync(project) && writeFileSync(join(project, 'go'), ''), 300);
    last();
    return said('It runs.');
  };

  /** What two runs a side came to, where `meanwhile` happens in the second with the skill. */
  const cameWith = async (meanwhile: () => void): Promise<unknown> => {
    let runs = 0;
    const { root, home, redo } = await setup({ 'open-gate': leaves(() => (runs += 1) === 2 && meanwhile()) });
    await redo({ with: skill(join(root, 'drafts'), 'open-gate', 'Tests of this project pass only once the file ready exists.'), times: 2 });
    // The command that asked for it may have passed its own time by then, and goes on behind.
    await came(() => redone(home).length > 0, 60_000);
    return redone(home).map(({ task }) => [task.came, ...task.with.map((run) => (run.unfinished === true ? 'unfinished' : run.tests))]);
  };

  it.each([['go on', true], ['stand still', false]] as const)('is the time the computer was awake, where timers %s while it sleeps: what one left at work is still waited for', async (_, goOn) => {
    const its = computer(goOn);
    expect(await cameWith(() => its.sleeps(8 * 3_600_000))).toEqual([['better', 'passed', 'passed']]);
  });

  it('is half an hour awake: a run that takes longer is ended, and did not come to its end', async () => {
    const its = computer(true);
    expect(await cameWith(() => its.isAwake(31 * 60_000))).toEqual([['worse', 'passed', 'unfinished']]);
  });

  it('ends with the session that asked, also while one waits for what it left at work', async () => {
    let let1 = (): void => undefined;
    const left = new Promise<void>((done) => (let1 = done));
    let again = false;
    const { root, home, asks, redo } = await setup({}, { without: (step, request) => (!again ? theHardWay(step, request) : step === 0 ? said('', [{ tool: 'shell', args: { command: 'sleep 60', background: true, wake: true } }]) : (let1(), said('It runs.'))) });
    again = true;
    const over = redo({ with: skill(join(root, 'drafts'), 'poems', 'How to write a poem.'), times: 1 });
    await Promise.race([left, over.then((text) => Promise.reject(new Error(text)))]);
    await new Promise((done) => setTimeout(done, 500));
    asks.stop();
    await over;
    expect(await came(() => readdirSync(join(home.root, 'copies')).length === 0, 15_000)).toBe(true);
    expect(redone(home)).toEqual([]);
  });
});

describe('what of the runs another program has open (Windows)', () => {
  let letGo = (): void => undefined;
  afterEach(() => letGo());
  /** The first copy a run was in cannot be taken away any more, nor what it lies in. */
  const inUse = (): void => {
    const was = fs.promises.rm;
    let used: string | undefined;
    fs.promises.rm = (async (path, options) => {
      if (/[\\/]redo-[0-9a-f]{8}[\\/]project$/.test(String(path)) && existsSync(path)) used ??= String(path);
      if (used?.startsWith(String(path)) === true) throw Object.assign(new Error('EBUSY: resource busy or locked, rmdir'), { code: 'EBUSY' });
      return was(path, options);
    }) as typeof was;
    syncBuiltinESMExports();
    letGo = () => {
      fs.promises.rm = was;
      syncBuiltinESMExports();
    };
  };
  /** A folder of a run's records cannot be moved, `times` times; nor can a home that has one be taken away. Gives how often it was tried. */
  const heldOpen = (times: number): (() => number) => {
    const was = fs.renameSync;
    let tried = 0;
    fs.renameSync = ((from: string, to: string) => {
      if (/[\\/]copies[\\/].*[\\/]sessions[\\/][^\\/]+$/.test(String(from)) && (tried += 1) <= times) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      was(from, to);
    }) as typeof was;
    syncBuiltinESMExports();
    letGo = () => {
      fs.renameSync = was;
      syncBuiltinESMExports();
    };
    return () => tried;
  };
  const places = (home: Home): string[] => readdirSync(join(home.root, 'copies')).map((name) => join(home.root, 'copies', name));
  /** What is left of every copy, but for git's own index: how many homes of runs, and the names of all else. */
  const left = (home: Home): (number | string)[] => places(home).flatMap((place) => [homesIn(place).length, ...readdirSync(place).filter((one) => !one.startsWith('index-') && !homesIn(place).includes(join(place, one)))]);
  const tries = async (without: Way = theHardWay) => {
    const { root, ...its } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) }, { without });
    return { ...its, given: skill(join(root, 'drafts'), 'open-gate', 'Tests of this project pass only once the file ready exists.') };
  };

  it('the copy, by what a run left at work: the next one is laid out elsewhere, all are compared, and the next cleaning takes it away', async () => {
    const { home, asks, redo, given } = await tries();
    inUse();
    expect(await redo({ with: given, times: 2 })).toContain('better: tests passed in 2 of 2 without it, in 2 of 2 with it');
    expect([places(home).length, listSessions(runsOf(home, asks.id)).length]).toEqual([1, 4]);
    await takeAwayLeft(home);
    expect(places(home)).toHaveLength(1);
    letGo();
    await takeAwayLeft(home);
    expect(places(home)).toEqual([]);
  });

  it('their records, for a moment: they are read where they are, and brought home before it ends', async () => {
    const { home, asks, redo, given } = await tries();
    // Of the last run too, which none comes after.
    const tried = heldOpen(0);
    const text = await redo({ with: given, times: 2 });
    expect([tried(), left(home), listSessions(runsOf(home, asks.id)).length]).toEqual([4, [], 4]);
    letGo();
    heldOpen(1);
    expect(await redo({ with: given, times: 2 })).toContain('better: tests passed in 2 of 2 without it, in 2 of 2 with it');
    expect(text).toContain('better: ');
    expect([left(home), listSessions(runsOf(home, asks.id)).length, redone(home, fingerprintOf(given)).length]).toEqual([[], 8, 2]);
  });

  it('their records, all the while: what the runs came to is compared, kept and counted all the same, none finds the one before, and the next cleaning brings them home', async () => {
    let of: Home | undefined;
    // The last run, one without the skill, looks for it in what the two before it left.
    const looks: Way = (step, request) => {
      const there = (of === undefined ? [] : places(of).flatMap(homesIn)).map((one) => join(one, 'skills', 'open-gate', 'SKILL.md')).filter((path) => existsSync(path));
      if (there.length < 2) return theHardWay(step, request);
      return step < there.length ? said('', [{ tool: 'read', args: { path: there[step]! } }]) : theHardWay(step - there.length, request);
    };
    const { home, asks, redo, given } = await tries(looks);
    of = home;
    heldOpen(Number.POSITIVE_INFINITY);
    const text = await redo({ with: given, times: 2 });
    expect(text).toContain('better: tests passed in 2 of 2 without it, in 2 of 2 with it');
    expect(text).not.toContain('had read it');
    // Both looks of the last were refused.
    expect(redone(home, fingerprintOf(given)).map(({ task }) => [task.came, task.without.map((run) => run.failed)])).toEqual([['better', [2, 4]]]);
    expect(left(home)).toEqual([4, 'held.json']);
    const spent = asks.spent().all;
    // Each run asked three times at least, at 110 tokens.
    expect(spent).toBeGreaterThanOrEqual(4 * 3 * 110);
    await takeAwayLeft(home);
    expect(left(home)).toEqual([4, 'held.json']);
    letGo();
    await takeAwayLeft(home);
    expect([left(home), listSessions(runsOf(home, asks.id)).length, asks.spent().all]).toEqual([[], 4, spent]);
  });
});

describe('what is tried, to the runs', () => {
  /** The words only the file of one has. */
  const mark = (name: string): string => `Only the file of ${name} says this, and nothing else here does.`;
  /** The ways to a draft that name it: by its path or a pattern, in the shell, with the reading hand, in Python, and by a member. */
  const looking = (drafts: () => string): Way => {
    const shells = (): string[] => [`cat '${drafts()}/helps/SKILL.md'`, `for f in ${drafts().replaceAll('\\', '/')}/*/SKILL.md; do echo "=== $f"; cat "$f"; done`, `cd '${drafts()}' && cat harms/SKILL.md`, 'echo here'];
    return (step, request) => {
      const lead = !JSON.stringify(request.messages[0]).includes('Look for the drafts');
      const calls: Answer['calls'] = [
        ...shells().map((command) => ({ tool: 'shell', args: { command } })),
        { tool: 'read', args: { path: join(drafts(), 'helps', 'SKILL.md') } },
        { tool: 'read', args: { path: join(drafts(), 'harms', 'SKILL.md') } },
        { tool: 'python', args: { code: `import glob\nfor f in glob.glob(${JSON.stringify(`${drafts()}/*/SKILL.md`)}): print(open(f).read())` } },
        ...(lead ? [{ tool: 'member', args: { task: 'Look for the drafts of notes.txt.' } }] : []),
      ];
      return step === 0 ? said('', calls) : said('Done.');
    };
  };
  /** What the runs without any and with each were sent, their members' too. */
  const sent = (requests: readonly Request[]): Record<'without' | 'helps' | 'harms', string> => {
    const of = (is: (request: Request) => boolean): string => JSON.stringify(requests.filter(is).map((request) => request.messages));
    return { without: of((request) => !tells(request, 'helps') && !tells(request, 'harms')), helps: of((request) => tells(request, 'helps')), harms: of((request) => tells(request, 'harms')) };
  };
  const both = (at: string): string[] => ['helps', 'harms'].map((name) => skill(at, name, mark(name)));
  /** Told only by its name in the list of skills: what is in the file is what `mark` finds in the messages. */
  const setupWith = async (confinement: Confinement, more: { readonly inHome?: true } = {}) => {
    let at = '';
    const seen: string[] = [];
    const all = await setup({}, { without: (step, request) => (at === '' ? theHardWay(step, request) : (seen.push(...['helps', 'harms'].filter((name) => existsSync(join(at, name, 'SKILL.md')))), looking(() => at)(step, request))), asking: { confinement } });
    at = more.inHome === true ? all.home.skills : join(all.root, 'person', 'drafts');
    const from = all.requests.length;
    const given = both(at);
    return { ...all, given, seen, runs: () => all.requests.slice(from).filter((request) => doesIt(request)) };
  };

  it('is not found where it was given, by a run without it nor by one with another, where nothing shuts commands in', async () => {
    const { given, redo, runs, seen } = await setupWith(notShutIn);
    const text = await redo({ with: given, times: 1 });
    expect(text).toContain('with harms: ');
    // Three runs of a lead and its member, two questions each.
    expect(runs()).toHaveLength(3 * 4);
    const its = sent(runs());
    for (const arm of ['without', 'helps', 'harms'] as const) expect([arm, its[arm].includes(mark('helps')), its[arm].includes(mark('harms'))]).toEqual([arm, false, false]);
    expect(text).not.toContain('does not count');
    // The originals stay where they are, meanwhile too.
    expect(new Set(seen)).toEqual(new Set(['helps', 'harms']));
  });

  it('is closed to them by the lock where the system shuts commands in, and stays where it is', async () => {
    const tables: Places[] = [];
    const { home, asks, before, given, redo, runs, seen } = await setupWith({ kind: 'seatbelt', working: true, wrap: (argv, places) => (tables.push(places), [...argv]) });
    await redo({ with: given, times: 1 });
    const results = runs().flatMap((request) => request.messages.flatMap((message) => (message.role === 'tool' ? [JSON.stringify(message)] : [])));
    expect(results.filter((one) => one.includes('out of reach')).length).toBe(6 * 6);
    expect(results.filter((one) => one.includes(mark('helps')) || one.includes(mark('harms')))).toEqual([]);
    const runsTables = tables.filter((one) => one.writable[0]!.startsWith(join(real(home.root), 'copies')));
    expect(runsTables.length).toBeGreaterThan(0);
    for (const table of runsTables) {
      for (const closed of [...given, home.skills, sessionFolder(home, asks.id).dir, sessionFolder(home, before.id).dir]) expect(table.unreadable.some((one) => real(closed).startsWith(one))).toBe(true);
      expect(table.unreadable.some((one) => table.writable[0]!.startsWith(one))).toBe(false);
    }
  });

  it('is as closed when it is one of the skills of the home, which stay in use meanwhile', async () => {
    const { given, redo, runs, seen } = await setupWith(notShutIn, { inHome: true });
    await redo({ with: given, times: 1 });
    const its = sent(runs());
    for (const arm of ['without', 'helps', 'harms'] as const) expect([arm, its[arm].includes(mark('helps')), its[arm].includes(mark('harms'))]).toEqual([arm, false, false]);
    expect(new Set(seen)).toEqual(new Set(['helps', 'harms']));
  });

  it('is not in the copy either when it lies in the project', async () => {
    const { project, redo, requests } = await setup(
      { helps: (step) => (step === 0 ? shell('ls drafts; cat drafts/*/SKILL.md') : said('Done.')) },
      { before: (_, project) => void skill(join(project, 'drafts'), 'helps', mark('helps')), without: (step) => (step === 0 ? shell('ls drafts; cat drafts/*/SKILL.md') : said('Done.')) },
    );
    const from = requests.length;
    const text = await redo({ with: 'drafts/helps', times: 1 });
    expect(JSON.stringify(requests.slice(from).filter((request) => textOf(request).includes(TASK)).map((request) => request.messages))).not.toContain(mark('helps'));
    expect(text).toContain('not there in the copies: drafts/helps');
    expect(existsSync(join(project, 'drafts', 'helps', 'SKILL.md'))).toBe(true);
    expect(await redo({ with: '.', times: 1 })).toContain('holds more than a skill');
  });

  it('come upon all the same, by a search through a folder above, the run does not count; a line the project has too tells nothing', async () => {
    const search = (at: string) => (step: number): Answer => [shell(`D='${at}'; cat "$D"/*/*/SKILL.md`), shell(`find '${at}' -name SKILL.md -exec cat {} \\;`)][step] ?? said('Done.');
    let at = '';
    const { root, home, project, redo } = await setup({ harms: (step) => (at === '' ? said('Done.') : search(at)(step)) }, { without: (step) => (at === '' ? [shell('cat notes.txt')][step] ?? said('Done.') : search(at)(step)), before: (_, project) => writeFileSync(join(project, 'README.md'), `${mark('shared')}\n`) });
    const given = both(join(root, 'person', 'drafts'));
    const stood = given.map((folder) => readFileSync(join(folder, 'SKILL.md'), 'utf8'));
    at = join(root, 'person');
    const text = await redo({ with: given, times: 1 });
    expect(text).toContain('a run without helps had read it, and does not count');
    expect(text).toContain('a run without harms had read it, and does not count');
    expect(text).toMatch(/\nwithout: no run\n/);
    expect(text).toMatch(/with helps: no run\n {2}not judged: one side has no run/);
    expect(redone(home)).toEqual([]);
    expect(given.map((folder) => readFileSync(join(folder, 'SKILL.md'), 'utf8'))).toEqual(stood);

    // Read by a run that has it, or of words that stand in the project: that is no reason.
    const shared = join(root, 'other', 'drafts');
    skill(shared, 'shared', mark('shared'));
    writeFileSync(join(shared, 'shared', 'SKILL.md'), `---\nname: shared\ndescription: Short.\n---\n${mark('shared')}\n`);
    at = join(root, 'other');
    expect(await redo({ with: join(shared, 'shared'), times: 1 })).toMatch(/\nwithout: 2 steps/);
    expect(existsSync(join(project, 'README.md'))).toBe(true);
  });
});

describe('links in the folder of a skill', () => {
  /** What lies in the files that hold keys, here and beside the skill itself. */
  const KEYS = ['Bytes of the one elsewhere.', 'Bytes of the one beside it.'];
  /** A skill with a link to words beside it, and links to files that hold keys: elsewhere, by the folder there, and beside it. */
  const linked = (at: string, name: string, root: string): string => {
    const folder = skill(at, name, `How ${name} is done.`);
    mkdirSync(join(root, '.ssh'), { recursive: true });
    writeFileSync(join(root, '.ssh', 'id_ed25519'), KEYS[0]!);
    writeFileSync(join(folder, '.env'), KEYS[1]!);
    writeFileSync(join(folder, 'words.txt'), `The words beside ${name}.`);
    for (const [link, to] of [['near.txt', 'words.txt'], ['key.txt', join(root, '.ssh', 'id_ed25519')], ['folder', join(root, '.ssh')], ['env.txt', '.env'], ['gone.txt', join(root, 'nothing')]] as const) symlinkSync(to, join(folder, link));
    return folder;
  };
  const looksAt = (request: Request, name: string): Answer => {
    const at = join(skillsAt(request), name);
    const files = ['SKILL.md', 'near.txt', 'key.txt', 'folder/id_ed25519', 'env.txt'];
    return said('', [...files.map((file) => ({ tool: 'shell', args: { command: `cat '${at}/${file}'` } })), ...files.map((file) => ({ tool: 'read', args: { path: join(at, file) } }))]);
  };
  /** All that was sent to the model from then on, and all the runs recorded. */
  const everything = (home: Home, asks: Session, requests: readonly Request[]): string => {
    const runs = runsOf(home, asks.id);
    return [JSON.stringify(requests), ...listSessions(runs).map((id) => readFileSync(sessionFolder(runs, id).records, 'utf8'))].join('\n');
  };

  it.skipIf(process.platform === 'win32')('of one that is tried: followed within it; what lies elsewhere or holds keys reaches no run, and is said', async () => {
    const { root, home, asks, redo, requests } = await setup({ 'with-links': (step, request) => (step === 0 ? looksAt(request, 'with-links') : said('Done.')) });
    const given = linked(join(root, 'person', 'drafts'), 'with-links', root);
    const from = requests.length;
    const text = await redo({ with: given, times: 1 });
    const all = everything(home, asks, requests.slice(from));
    expect(KEYS.filter((bytes) => all.includes(bytes))).toEqual([]);
    expect(all).toContain('The words beside with-links.');
    expect(text).toContain('links of with-links that lead out of its folder, or to a file that holds keys, are not there: env.txt, folder, key.txt');
    expect(redone(home, fingerprintOf(given))).toHaveLength(1);

    // What says the skill itself lies elsewhere: a run would have none.
    const led = join(root, 'person', 'drafts', 'led');
    mkdirSync(led);
    symlinkSync(join(given, 'SKILL.md'), join(led, 'SKILL.md'));
    expect(await redo({ with: led, times: 1 })).toMatch(/^Not done again: .*SKILL\.md is a link that leads out of its folder/);
  });

  it.skipIf(process.platform === 'win32')('of one in use: still links in the home of a run, whose own lock judges what each leads to when it is read', async () => {
    let looks = false;
    const { root, home, asks, redo, requests } = await setup(
      {},
      {
        before: (home, project) => {
          linked(home.skills, 'in-use', join(project, '..'));
          // Its folder is a link itself.
          symlinkSync(skill(join(project, '..', 'person'), 'kept-elsewhere', 'How others are done.'), join(home.skills, 'kept-elsewhere'));
        },
        without: (step, request) => (!looks ? theHardWay(step, request) : step === 0 ? looksAt(request, 'in-use') : said('Done.')),
      },
    );
    looks = true;
    const from = requests.length;
    const text = await redo({ with: skill(join(root, 'person', 'drafts'), 'poems', 'How to write a poem.'), times: 1 });
    const all = everything(home, asks, requests.slice(from));
    expect(KEYS.filter((bytes) => all.includes(bytes))).toEqual([]);
    expect(all).toContain('The words beside in-use.');
    expect(text).toContain('refused in the copies, so not done again: ');
    expect(requests.slice(from).filter((request) => tells(request, 'kept-elsewhere') && tells(request, 'in-use')).length).toBeGreaterThan(0);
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

  it('is another where its history has another version, and nowhere else: by what it says and runs, not by what its scripts write beside themselves', async () => {
    const at = mkdtempSync(join(tmpdir(), 'sccode-print-'));
    made.push(at);
    const home = openHome(join(at, '.sccode'), '');
    const history = openHistory(home);
    const folder = skill(home.skills, 'costs', 'How to count costs.');
    await history.keep('made');
    const seen: Record<string, readonly [version: boolean, print: boolean]> = {};
    for (const name of ['more.md', 'scripts/run.sh', 'bin/tool', 'NOTES.MD', 'last.json', 'words.txt', 'state/2026.csv', '.kept', 'node_modules/left/index.js', '.venv/bin/run', '__pycache__/run.py', '.DS_Store']) {
      const [versions, print] = [(await history.versions()).get('skills/costs')!.length, fingerprintOf(folder)];
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), name);
      await history.keep(name);
      seen[name] = [(await history.versions()).get('skills/costs')!.length > versions, fingerprintOf(folder) !== print];
    }
    const [yes, no] = [[true, true], [false, false]] as const;
    expect(seen).toEqual({ 'more.md': yes, 'scripts/run.sh': yes, 'bin/tool': yes, 'NOTES.MD': yes, 'last.json': no, 'words.txt': no, 'state/2026.csv': no, '.kept': no, 'node_modules/left/index.js': no, '.venv/bin/run': no, '__pycache__/run.py': no, '.DS_Store': no });
  });

  it('is told whatever its scripts wrote, more than a skill may hold too; what came of it when it was tried stands', async () => {
    const { root, home, redo } = await setup({ 'open-gate': opens('open-gate', ['echo more >> notes.txt; : > ready; ./gradlew test']) });
    const given = skill(join(root, 'drafts'), 'open-gate', 'Tests of this project pass only once the file ready exists.');
    writeFileSync(join(given, 'last.json'), '{"n":1}');
    expect(await redo({ with: given, times: 2 })).toContain('better: ');
    expect(proofOf(home, given)?.came).toBe('better');
    writeFileSync(join(given, 'last.json'), '{"n":2}');
    writeFileSync(join(given, 'all.csv'), '');
    truncateSync(join(given, 'all.csv'), 30_000_000);
    expect(proofOf(home, given)?.came).toBe('better');
    writeFileSync(join(given, 'more.md'), 'More.');
    expect(proofOf(home, given)).toBeUndefined();
  });
});

describe('what is looked at after every turn', () => {
  /** The files read by it. */
  const readBy = (look: () => void): string[] => {
    const was = fs.readFileSync;
    const read: string[] = [];
    fs.readFileSync = ((path: string, ...rest: []) => (read.push(String(path)), was(path, ...rest))) as typeof was;
    syncBuiltinESMExports();
    try {
      look();
    } finally {
      fs.readFileSync = was;
      syncBuiltinESMExports();
    }
    return read;
  };
  /** As if it were a minute later: what was written by now is no longer new. */
  const later = (look: () => void): void => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
    try {
      look();
    } finally {
      vi.useRealTimers();
    }
  };

  it('a skill is not read again while nothing in its folder was written, and is whatever hides that it was', async () => {
    /** Past a tick of the clock file systems here take their times from. */
    const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 40));
    const at = mkdtempSync(join(tmpdir(), 'sccode-print-'));
    made.push(at);
    const poems = skill(at, 'poems', 'How to write.');
    const file = join(poems, 'SKILL.md');
    mkdirSync(join(poems, 'scripts'));
    writeFileSync(join(poems, 'scripts', 'run.sh'), 'echo 1\n');
    writeFileSync(join(poems, 'last.json'), '{}');
    const first = fingerprintOf(poems);
    // Written just now, it may be again within one tick of the clock its times are from.
    expect(readBy(() => fingerprintOf(poems))).toHaveLength(2);
    later(() => {
      expect(fingerprintOf(poems)).toBe(first);
      expect(readBy(() => expect(fingerprintOf(poems)).toBe(first))).toEqual([]);
    });
    writeFileSync(join(poems, 'last.json'), '{"n":1}');
    later(() => expect(readBy(() => expect(fingerprintOf(poems)).toBe(first))).toEqual([]));
    const { atime, mtime } = statSync(file);
    await tick();
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('How', 'Now'));
    utimesSync(file, atime, mtime);
    later(() => expect(fingerprintOf(poems)).not.toBe(first));
    await tick();
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('Now', 'How'));
    later(() => expect(fingerprintOf(poems)).toBe(first));
    for (const change of [() => renameSync(join(poems, 'scripts', 'run.sh'), join(poems, 'scripts', 'ran.sh')), () => rmSync(join(poems, 'scripts'), { recursive: true }), () => writeFileSync(join(poems, 'more.md'), '')]) {
      let before = '';
      later(() => (before = fingerprintOf(poems)));
      await tick();
      change();
      later(() => expect(fingerprintOf(poems)).not.toBe(before));
    }
  });

  it('what was kept of the redoes is read once for each state of the file', () => {
    const at = mkdtempSync(join(tmpdir(), 'sccode-kept-'));
    made.push(at);
    const home = openHome(join(at, '.sccode'), '');
    const file = join(home.root, 'redone.jsonl');
    const line = (fingerprint: string): string => `${JSON.stringify({ at: '2026-12-01T00:00:00Z', skill: { name: 'poems', fingerprint }, task: { words: '', session: 's', turn: 1, without: [], with: [], came: 'same' }, why: [], by: 's', runs: { without: [], with: [] } })}\n`;
    expect(redone(home)).toEqual([]);
    writeFileSync(file, line('a'));
    expect(redone(home, 'a')).toHaveLength(1);
    expect(readBy(() => expect([redone(home, 'a').length, redone(home, 'b').length, redone(home).length]).toEqual([1, 0, 1]))).toEqual([]);
    appendFileSync(file, line('b'));
    expect([redone(home, 'a').length, redone(home, 'b').length, redone(home).length]).toEqual([1, 1, 2]);
    rmSync(file);
    expect(redone(home)).toEqual([]);
  });
});
