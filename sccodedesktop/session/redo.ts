/**
 * An earlier task done again, without a skill and with it, to see whether the skill is any good.
 *
 * The person's words that began a turn are said once more in a copy of the project as it stood then (`asitwas.ts`), to
 * the model the asking session is at, several times a side, and the ruler compares the records (`ruler/redo.ts`). Each run is a session like any
 * other, with the same instructions and tools, but in a home of its own beside the copy: what sccode knows by now is
 * laid into it (the seed, the notes, the skills in use), nothing is brought back from it. So a run finds neither the
 * session it repeats nor the runs before it, has no sign-ins and no outside services, and what it writes down is gone
 * with it. The skill stands among the others in that home, told by its name and what it is for; whether the model opens
 * it is part of what is tried. One of the same name is left out on both sides.
 *
 * What is tried is read once, at the start, and a run has it in its own home or not at all: a model looking for why a test
 * fails reads whatever it comes upon, a draft beside the project as well. So the folders the skills were given in, the
 * home's skills with their history, its sessions and the other copies are shut to all runs, by the lock (`Places.shut`).
 * Where no sandbox holds that, a search through a folder above still finds them. So what came back in a run is looked at
 * too: one that was given lines of a SKILL.md it was to do without does not count. The originals stay as they are.
 *
 * No one is there to be asked: what would change something beyond this computer, act on a page or reach the project
 * itself is refused, and said as what could not be done again. Both sides are refused the same.
 *
 * The runs belong to the session that asked: they spend from its purse, each within one of its own, end when it is
 * stopped, and their records are kept inside it (`sessions/<id>/redone/`), where nothing that goes through the person's
 * sessions meets them. What came of it is appended to the home's `redone.jsonl`, with the skill's fingerprint: a proof is
 * of these contents, not of a name. It lies outside `skills/`, so no hand of the agent writes it: what is judged does not
 * keep its own score.
 */

import { createHash } from 'node:crypto';
import { appendFileSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { cp, lstat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { fromHome, holdsKeys, inside, real, toGate, type Lock } from '@sccode/hands';
import { tokensOf, type Line, type SessionFact } from '@sccode/home/format';
import { endsWhole, farAt, listSessions, madeByTools, openHome, readRecord, rulesNow, saysOrRuns, sessionFolder, type Home, type Rule, type SessionFolder } from '@sccode/home/store';
import { asCompared } from '@sccode/home/within';
import type { Hand, HandContext, HandResult, Model } from '@sccode/kernel';
import { outcomes } from '@sccode/ruler/outcomes';
import { judgeRedo, together, type Came, type RedoneTask, type RunCount } from '@sccode/ruler/redo';

import { asItWas, away, homeFor, homesIn, keepRecords, runsOf, type AsItWas } from './asitwas.ts';
import { file as foldersFile, formerly, nowAt, type Folder } from './foldersknown.ts';
import { pathsOf, projectNotesFile } from './prompt.ts';
import type { Run } from './repositoryground.ts';
import type { Session } from './session.ts';
import { findSkills, readSkill, usable } from './skills.ts';
import { turnOf } from './turns.ts';

export type { Came, RedoneTask, RunCount };

/** What came of a task done again with a skill, as the home keeps it. */
export interface RedoneLine {
  readonly at: string;
  readonly skill: { readonly name: string; /** Of its contents (`fingerprintOf`). */ readonly fingerprint: string };
  readonly task: RedoneTask;
  /** The facts it was judged by. */
  readonly why: readonly string[];
  /** The model that did it, as records name it. */
  readonly model?: string;
  /** The session that had it done, and there the sessions it was done in. */
  readonly by: string;
  readonly runs: { readonly without: readonly string[]; readonly with: readonly string[] };
}

const fileOf = (home: Home): string => join(home.root, 'redone.jsonl');
/** Read once for each state of the file: it only grows, and is looked at for every skill after every turn. */
const read = new Map<string, { readonly mark: string; readonly lines: readonly RedoneLine[] }>();
/** What was kept of this version of a skill, oldest first; of all, without one. */
export function redone(home: Home, fingerprint?: string): RedoneLine[] {
  const file = fileOf(home);
  const its = statSync(file, { throwIfNoEntry: false });
  if (its === undefined) return [];
  const mark = `${String(its.size)} ${String(its.mtimeMs)}`;
  let known = read.get(file);
  if (known?.mark !== mark) {
    known = {
      mark,
      lines: readFileSync(file, 'utf8').split('\n').flatMap((text) => {
        try {
          const line = JSON.parse(text) as RedoneLine;
          return typeof line.skill.fingerprint === 'string' && Array.isArray(line.task.with) ? [line] : [];
        } catch {
          return [];
        }
      }),
    };
    read.set(file, known);
  }
  return known.lines.filter((line) => fingerprint === undefined || line.skill.fingerprint === fingerprint);
}
/** Which way it went over all the tasks this version was tried on; undefined: on none. */
export function cameOf(home: Home, fingerprint: string): Came | undefined {
  const all = redone(home, fingerprint);
  return all.length === 0 ? undefined : together(all.map((line) => line.task.came));
}
const keep = (home: Home, line: RedoneLine): void => appendFileSync(fileOf(home), `${endsWhole(fileOf(home)) ? '' : '\n'}${JSON.stringify(line)}\n`, { flush: true });

/** Made by the system or by running it: no part of what a skill says. */
const NOT_ITS: ReadonlySet<string> = new Set(['.DS_Store', 'Thumbs.db', '__pycache__', '.git']);
const SKILL_FILES = 2_000;
const SKILL_BYTES = 20_000_000;
const tooMuch = (folder: string): Error => new Error(`${folder} holds more than a skill does`);

const slashed = (path: string): string => path.split(sep).join('/');
/** What a skill is told by is what its history keeps versions of. What its scripts write beside themselves makes no other of it. */
const tellsIt = (path: string): boolean => saysOrRuns(path) && !path.split('/').some(madeByTools);

interface SkillFile {
  /** From the skill's folder. */
  readonly path: string;
  readonly bytes: Buffer;
  readonly mode: number;
}
interface Held {
  readonly fingerprint: string;
  readonly files: readonly SkillFile[];
  /** The links not followed, from the skill's folder. */
  readonly left: readonly string[];
}
/**
 * A skill's files as they are now, what its links lead to within its folder with them, and its fingerprint. What lies
 * elsewhere was not given, and a file that holds keys is known to the lock by its name, which here would be the link's:
 * neither goes along. Not `whole`: the fingerprint alone, and only what it is made of is read.
 */
function held(folder: string, whole: boolean): Held {
  const own = real(folder);
  const sum = createHash('sha256');
  const files: SkillFile[] = [];
  const left: string[] = [];
  let [count, size] = [0, 0];
  const counted = (bytes: Buffer): Buffer => {
    if ((count += 1) > SKILL_FILES || (size += bytes.length) > SKILL_BYTES) throw tooMuch(folder);
    return bytes;
  };
  /** `led`: come to through a link, which the fingerprint has as it is written. */
  const take = (at: string, led: boolean): void => {
    for (const name of readdirSync(at).filter((one) => !NOT_ITS.has(one)).sort()) {
      const path = join(at, name);
      const its = lstatSync(path);
      if (its.isDirectory()) {
        if (whole || !madeByTools(name)) take(path, led);
        continue;
      }
      const from = slashed(relative(folder, path));
      const tells = !led && tellsIt(from);
      if ((!its.isFile() && !its.isSymbolicLink()) || (!whole && !tells)) continue;
      const bytes = counted(its.isFile() ? readFileSync(path) : Buffer.from(readlinkSync(path)));
      if (tells) sum.update(`${from}\0${its.isFile() ? 'file' : 'link'}\0${String(bytes.length)}\0`).update(bytes);
      if (!whole) continue;
      if (its.isFile() && !led) {
        files.push({ path: relative(folder, path), bytes, mode: its.mode });
        continue;
      }
      const to = leadsTo(path);
      if (to === undefined) continue;
      if (!inside(to, own) || holdsKeys(to)) {
        left.push(from);
        continue;
      }
      const there = statSync(to);
      if (there.isFile()) files.push({ path: relative(folder, path), bytes: its.isFile() ? bytes : counted(readFileSync(to)), mode: there.mode });
      // One to a folder it lies in has no end.
      else if (there.isDirectory() && !inside(real(at), to)) take(path, true);
    }
  };
  take(folder, false);
  return { fingerprint: sum.digest('hex'), files, left };
}
/** What is at the end of a link; undefined: nothing, or nothing to be reached. */
function leadsTo(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}
/** The clock a file system takes its times from may tick as slowly as this (2 s on some): what was written since may be written again unseen. */
const TICK_NS = 5_000_000_000n;
/**
 * What a skill is told by, by sizes and times, without reading it: the same as long as nothing of it was written. When
 * a file last changed cannot be set back by what changes it, unlike when it was last written. Undefined when something
 * is too new to tell.
 */
function stateOf(folder: string): string | undefined {
  const all: string[] = [];
  let newest = 0n;
  let size = 0;
  const look = (at: string): void => {
    for (const name of readdirSync(at).filter((one) => !NOT_ITS.has(one)).sort()) {
      const path = join(at, name);
      const its = lstatSync(path, { bigint: true });
      if (its.isDirectory()) {
        if (!madeByTools(name)) look(path);
      } else if ((its.isFile() || its.isSymbolicLink()) && tellsIt(slashed(relative(folder, path)))) {
        all.push(JSON.stringify([relative(folder, path), its.isFile(), ...[its.ino, its.size, its.mtimeNs, its.ctimeNs].map(String)]));
        if (all.length > SKILL_FILES || (size += Number(its.size)) > SKILL_BYTES) throw tooMuch(folder);
        for (const time of [its.mtimeNs, its.ctimeNs]) if (time > newest) newest = time;
      }
    }
  };
  look(folder);
  return newest + TICK_NS < BigInt(Date.now()) * 1_000_000n ? all.join('\n') : undefined;
}
const printed = new Map<string, { readonly state: string; readonly fingerprint: string }>();
/** Tells a skill from any other: what it says and runs, by names and bytes, whatever the folder is called. Worked out anew when something of that was written, or may have been. */
export function fingerprintOf(folder: string): string {
  const state = stateOf(folder);
  const had = printed.get(folder);
  if (state !== undefined && had?.state === state) return had.fingerprint;
  const { fingerprint } = held(folder, false);
  if (state !== undefined) printed.set(folder, { state, fingerprint });
  return fingerprint;
}

/** What each question of a finished run spent, and when: such a record does not change any more. */
const spentIn = new Map<string, readonly { readonly at: string; readonly tokens: number }[]>();
const spentBy = (runs: Home, since: string, over: boolean): number => {
  if (!existsSync(runs.sessions)) return 0;
  let total = 0;
  for (const id of listSessions(runs)) {
    const folder = sessionFolder(runs, id);
    const its = spentIn.get(folder.dir) ?? readRecord(folder).lines.flatMap((line) => (line.kind === 'model' ? [{ at: line.at, tokens: tokensOf(line) }] : []));
    if (over) spentIn.set(folder.dir, its);
    for (const one of its) if (one.at >= since) total += one.tokens;
  }
  return total;
};

/** The model runs are done by; `speaking`: as records name it. */
export interface RunModel {
  readonly model: Model;
  readonly window: number;
  readonly speaking: string | undefined;
}
/** Opening the session of a run: all else is as the asking one has it. */
export interface RunOpening {
  readonly home: Home;
  readonly by: RunModel;
  readonly project: string;
  /** The home that one lies in. */
  readonly outer: string;
  /** What it is not to find. */
  readonly shut: readonly string[];
  readonly again: NonNullable<SessionFact['again']>;
}
export interface RedoSetup {
  /** Asked for by a session that learns: no one is there to say yes, and it is only read-only for the rest. */
  readonly unasked?: true;
  readonly home: Home;
  /** The session that asks. */
  readonly session: string;
  /** What a folder is given from. */
  readonly project: string;
  readonly lock: Lock;
  readonly now: () => Date;
  /** The person's git (`repository.ts`). */
  readonly run: Run;
  readonly person?: string;
  readonly open: (opening: RunOpening) => Session;
  /** The one the asking session is at. Taken once for all the runs of a call: another chosen meanwhile would part the sides. */
  readonly model: () => RunModel;
  /** Whether the asking session may spend more. */
  readonly canSpend: () => boolean;
}
export interface Redo {
  readonly hand: Hand;
  /** Tokens the runs spent from a moment on (an ISO time; empty: ever), the one at work with them. */
  spentSince(at: string): number;
  /** Ends what is being done again; over once what it was done in is taken away. */
  close(): Promise<void>;
}

const TIMES = 2;
const MOST_TIMES = 3;
const MOST_SKILLS = 4;
/** A run may spend so many times what the turn did, within these. */
const PURSE = { times: 3, least: 60_000, most: 300_000 };
const RUN_MS = 30 * 60_000;
/** A command the agent asked to be woken by may end, and it goes on then; one that never ends is not waited for longer. */
const LEFT_MS = 10 * 60_000;
/** Both go by in beats. While the computer sleeps the clock on the wall goes on, and on some systems timers do: all that while is one beat. */
const BEAT_MS = 30_000;
const afterAwake = (ms: number, act: () => void): NodeJS.Timeout => {
  let left = ms;
  const beats = setInterval(() => {
    if ((left -= BEAT_MS) > 0) return;
    clearInterval(beats);
    act();
  }, BEAT_MS);
  return beats;
};
/** A line of a skill so long (in UTF-8) stands nowhere else by chance; shorter ones may (`npm test`). */
const LINE_BYTES = 40;
/** Runs the model service failed in before it is given up. */
const MOST_FAILED = 2;

interface Candidate {
  readonly name: string;
  /** The folder it is given in, and what it held then: what is tried stays the same whatever becomes of that one. */
  readonly folder: string;
  readonly files: readonly SkillFile[];
  readonly left: readonly string[];
  readonly fingerprint: string;
}
interface Task {
  readonly session: string;
  readonly turn: number;
  readonly words: string;
  /** Where the project is now. */
  readonly project: string;
  /** Its folder by every path it goes by, or went by. */
  readonly names: readonly string[];
  readonly was: RunCount;
  /** What of it the runs have not, in words. */
  readonly notes: readonly string[];
  readonly then: { readonly at: string; readonly store: string; readonly tree: string; readonly hidden?: string };
}
interface Went {
  readonly id: string;
  readonly count: RunCount;
  /** The skill's file was opened. */
  readonly opened: boolean;
  readonly refused: readonly string[];
  /** It named the project itself, where the task is done already. */
  readonly strayed: boolean;
  /** The model service failed: it says nothing of the skill. */
  readonly failed?: string;
  /** Of the skills it was to do without, those of whose file a line came back to it. */
  readonly had: readonly { readonly name: string; readonly lines: readonly string[] }[];
}

const isItsText = (file: SkillFile): boolean => file.path.toUpperCase() === 'SKILL.MD';
/** What tells a SKILL.md by its own words. */
const linesOf = ({ files }: Candidate): string[] =>
  files.filter(isItsText).flatMap((file) => file.bytes.toString('utf8').split('\n').map((line) => line.trim()).filter((line) => Buffer.byteLength(line) >= LINE_BYTES));

/** Said to the model, and no more done. */
class Not extends Error {}

/** One run at a time in the whole program: two would have the same project's tests take the same ports, and each the other's time. */
let before: Promise<unknown> = Promise.resolve();
async function inTurn<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const turn = before;
  let over = (): void => undefined;
  const mine = new Promise<void>((done) => (over = done));
  before = turn.then(() => mine);
  try {
    await Promise.race([turn, new Promise((stopped) => (signal.aborted ? stopped(undefined) : signal.addEventListener('abort', stopped, { once: true })))]);
    if (signal.aborted) throw new Not('stopped: nothing was compared');
    return await work();
  } finally {
    over();
  }
}

/** A text as a pattern that is found where the same text is. */
const asPattern = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/** Where a text names one of these folders, or what is in it; not one beside it whose name begins alike. In Chinese the next word follows a path without a space. */
const naming = (folders: readonly string[]): RegExp => {
  const longestFirst = [...new Set(folders.flatMap((one) => [one, slashed(one)]))].sort((a, b) => b.length - a.length);
  return new RegExp(`(?:${longestFirst.map(asPattern).join('|')})(?![\\w-]|\\.\\w)`, 'g');
};
/** Paths of the project named in a text lead to the same place in the copy. */
const moved = (text: string, from: readonly string[], to: string): string => text.replace(naming(from), (one) => (from.includes(one) ? to : slashed(to)));

/** A record as counts: every turn of it, for what a command left running brings about is part of the work. */
export function countOf(lines: readonly Line[], more = 0): RunCount {
  const turns = outcomes(lines);
  // Of the last that ran: how it had stood before that says nothing of how it stands.
  const tests = turns.map((turn) => turn.tests).findLast((one) => one !== 'none');
  const ended = turns.at(-1)?.ended;
  const sum = (of: (turn: (typeof turns)[number]) => number): number => turns.reduce((all, turn) => all + of(turn), 0);
  return { steps: sum((turn) => turn.calls), failed: sum((turn) => turn.failedCalls), tokens: sum((turn) => turn.tokens) + more, ms: sum((turn) => turn.ms), tests: tests === 'passed' || tests === 'failed' ? tests : 'none', ...(ended === 'done' ? {} : { unfinished: true as const }) };
}

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const firstOf = (all: readonly string[], between: string): string => [...all.slice(0, 8), ...(all.length > 8 ? [`and ${String(all.length - 8)} more`] : [])].join(between);
const refusedIn = (lines: readonly Line[]): string[] => {
  const calls = new Map(lines.flatMap((line) => (line.kind === 'call' ? [[line.id, line] as const] : [])));
  return lines.flatMap((line) => {
    if (line.kind !== 'gate' || line.allow) return [];
    const call = calls.get(line.call);
    const args = (call?.args ?? {}) as { readonly command?: unknown; readonly path?: unknown };
    const what = [args.command, args.path].find((one) => typeof one === 'string') as string | undefined;
    return [cut((what ?? call?.tool ?? line.call).replace(/\s+/g, ' '), 100)];
  });
};
const thousands = (tokens: number): string => `${String(Math.round(tokens / 1000))}k tokens`;
const told = ({ steps, failed, tokens, ms, tests, unfinished }: RunCount): string =>
  `${String(steps)} steps (${String(failed)} failed), ${thousands(tokens)}, ${String(Math.max(1, Math.round(ms / 60_000)))} min, ${unfinished === true ? 'did not come to an end' : tests === 'none' ? 'no test result' : `tests ${tests}`}`;

export function openRedo(setup: RedoSetup): Redo {
  const { home, now } = setup;
  /** Homes of runs whose records are not in the session's folder yet: at work, or not to be moved for now. */
  const atWork = new Set<Home>();
  const working = new Set<Promise<unknown>>();
  const closed = new AbortController();

  const taskOf = (session: string, turn: number): Task => {
    const folder = sessionFolder(home, session);
    if (!/^[\w-]+$/.test(session) || !existsSync(folder.records)) throw new Not(`there is no session ${session}`);
    const { lines } = readRecord(folder);
    const head = lines[0];
    if (head?.kind !== 'session') throw new Not(`the record of ${session} cannot be read`);
    if (farAt(home, head.project) !== undefined) throw new Not('that project lies on a server: it is not copied here');
    const its = turnOf(home, session, turn);
    if (its === undefined || its.words.trim() === '') throw new Not(`turn ${String(turn)} of ${session} was not begun by the person's words`);
    if (!its.plain) throw new Not('pictures or files were handed over with those words, and they are not handed over again');
    if (its.ended === 'running') throw new Not('that turn is still running');
    const start = lines.findLast((line) => line.kind === 'snapshot' && line.turn === turn && line.edge === 'start');
    const store = join(folder.dir, 'snapshots');
    if (start?.kind !== 'snapshot' || !existsSync(store)) throw new Not('there is no snapshot of the project as that turn began');
    if (start.also !== undefined && start.also.length > 0) throw new Not(`that session worked in folders beside the project too (${start.also.map((one) => one.folder).join(', ')}), and those are not copied`);
    // Renamed or moved since, it is still that project.
    const project = nowAt(home, head.project);
    if (!existsSync(project)) throw new Not(`${head.project} is not there any more`);
    // Where something else is by now, a path it had means that.
    const names = [...new Set([project, real(project), ...[head.project, ...formerly(home, project)].filter((one) => !existsSync(one) || real(one) === real(project))])];
    return {
      session,
      turn,
      words: its.words,
      project,
      names,
      was: countOf(lines.slice(lines.findIndex((line) => line.kind === 'turn-start' && line.n === turn), lines.findLastIndex((line) => line.kind === 'turn-end' && line.n === turn) + 1)),
      notes: [...(its.after === 0 ? [] : ['the words were said in the middle of a conversation: the runs have the words alone']), ...(its.interjected === 0 ? [] : [`the person said more while it ran (${String(its.interjected)} times): the runs have the first words alone`])],
      then: { at: its.at, store, tree: start.tree, ...(start.hidden === undefined ? {} : { hidden: start.hidden }) },
    };
  };

  const candidateOf = async (given: string, task: Task, ctx: HandContext): Promise<Candidate> => {
    const path = real(resolve(setup.project, fromHome(given)));
    const folder = basename(path).toUpperCase() === 'SKILL.MD' ? dirname(path) : path;
    if ([home.root, task.project].some((one) => inside(real(one), folder))) throw new Not(`${folder} holds more than a skill`);
    const decision = await setup.lock.check({ kind: 'read', path: join(folder, 'SKILL.md') }, ctx.signal);
    if (!decision.allow) {
      await ctx.gate(toGate(decision));
      throw new Not(`${given} may not be read: ${decision.note ?? ''}`);
    }
    if (!existsSync(join(folder, 'SKILL.md'))) throw new Not(`there is no SKILL.md in ${folder}`);
    const { name, problem } = readSkill(join(folder, 'SKILL.md'));
    if (problem !== undefined) throw new Not(`${folder} is no skill that can be used: ${problem}`);
    let its: Held;
    try {
      its = held(folder, true);
    } catch (error) {
      throw new Not((error as Error).message);
    }
    if (!its.files.some(isItsText)) throw new Not(`${join(folder, 'SKILL.md')} is a link that leads out of its folder: what lies there is not laid out for the runs`);
    return { name, folder, ...its };
  };

  /** What a run knows: the home as it is now, but for the skills tried, and `one` of them. */
  const homeIn = async (copy: AsItWas, task: Task, tried: readonly Candidate[], one: Candidate | undefined): Promise<Home> => {
    const root = await homeFor(copy.place, home, setup.session);
    const its = openHome(root, existsSync(home.seed) ? readFileSync(home.seed, 'utf8') : '');
    const { names } = task;
    for (const [from, to] of [[join(home.notes, 'person.md'), join(its.notes, 'person.md')], [join(home.notes, 'self.md'), join(its.notes, 'self.md')], [projectNotesFile(home, task.project), projectNotesFile(its, copy.project)]] as const) {
      if (existsSync(from)) writeFileSync(to, moved(readFileSync(from, 'utf8'), names, copy.project));
    }
    // To a run the copy is the project: what is for this one alone names it by a path it goes by here.
    const paths = [...new Set([...names, ...pathsOf(home, task.project), ...pathsOf(home, real(task.project))])];
    writeFileSync(foldersFile(its), JSON.stringify({ [real(copy.project)]: { is: '', was: paths } satisfies Folder }));
    // A link stays one: what it leads to is judged by the run's own lock, when it is read.
    const kept = { recursive: true, dereference: false, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE };
    const laid = async (from: string, to: string): Promise<void> => {
      // Where the system lets no link be made (Windows), the rest without them.
      await cp(from, to, kept).catch(() => cp(from, to, { ...kept, filter: async (one) => !(await lstat(one)).isSymbolicLink() })).catch(() => undefined);
    };
    // One that is tried lies under the name of its folder: what the home has there goes by another, in all runs alike.
    const tryNames = new Set(tried.map((other) => asCompared(basename(other.folder))));
    const taken = new Set([...tryNames, ...readdirSync(home.skills).map(asCompared)]);
    const placeOf = (folder: string): string => {
      const [first = '', ...rest] = relative(home.skills, folder).split(sep);
      let name = first;
      while (tryNames.has(asCompared(first)) && taken.has(asCompared(name))) name = `other-${name}`;
      return join(its.skills, name, ...rest);
    };
    for (const skill of usable(findSkills({ home, folders: [], project: paths, user: undefined }))) {
      if (skill.place !== 'home' || tried.some((other) => other.name === skill.name || other.folder === real(skill.folder))) continue;
      await laid(real(skill.folder), placeOf(skill.folder));
    }
    for (const file of one?.files ?? []) {
      const to = join(its.skills, basename(one!.folder), file.path);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, file.bytes, { mode: file.mode });
    }
    // What the person never lets happen, does not here; and what a run is not to do at all.
    const rules: Rule[] = [...rulesNow(home).rules.filter((rule) => 'deny' in rule), { deny: 'browse' } as Rule, ...(inside(copy.place, task.project) ? [] : [{ deny: 'write', path: real(task.project) } as Rule])];
    writeFileSync(join(root, 'rules.json'), `${JSON.stringify({ rules }, null, 2)}\n`);
    return its;
  };

  /** What no run finds: what is tried, where it was given; and of the home, what was done and learnt in it, and the other copies; and what is left of the runs before. */
  const shutTo = (copy: AsItWas, task: Task, tried: readonly Candidate[], its: Home): readonly string[] => {
    const copies = dirname(copy.place);
    const others = [...readdirSync(copies).map((name) => join(copies, name)).filter((one) => one !== copy.place && !inside(real(task.project), one)), ...homesIn(copy.place).filter((one) => one !== its.root)];
    return [...tried.map((one) => one.folder), ...['skills', 'sessions', 'history', 'derived', 'growth.jsonl', 'redone.jsonl'].map((name) => join(home.root, name)), ...others];
  };
  /** Until its turn is over, and those that begin by themselves on what it left at work; `ended`: it was told to end. */
  const over = async (session: Session, words: string, ended: AbortSignal): Promise<void> => {
    await session.send(words);
    for (;;) {
      const waits = session.running ? undefined : session.awaits();
      if (!session.running && (waits === undefined || ended.aborted)) return;
      let off = (): void => undefined;
      let left: NodeJS.Timeout | undefined;
      const gaveUp = await new Promise<boolean>((done) => {
        off = session.on((event) => {
          if (event.kind === 'turn' && !event.running) done(false);
        });
        // A turn at work ends once it is told to.
        if (waits === undefined) return;
        ended.addEventListener('abort', () => done(true), { once: true });
        if (waits.members === 0) left = afterAwake(LEFT_MS, () => done(true));
      });
      off();
      clearInterval(left);
      if (gaveUp && !session.running) return;
    }
  };

  /** Lays the project out as it was, without the skills tried where they lie in it. */
  const layOut = async (copy: AsItWas, task: Task, tried: readonly Candidate[], signal: AbortSignal): Promise<readonly string[]> => {
    const notes = [...(await copy.lay(signal))];
    for (const { folder } of tried) {
      // Where a link stood then, it may lead out of the copy.
      const there = real(resolve(copy.project, relative(real(task.project), folder)));
      if (!inside(there, copy.place) || !existsSync(there)) continue;
      await away(there);
      notes.push(`not there in the copies: ${slashed(relative(copy.project, there))}`);
    }
    return notes;
  };

  const runOnce = async (copy: AsItWas, task: Task, tried: readonly Candidate[], one: Candidate | undefined, by: RunModel, signal: AbortSignal): Promise<Went> => {
    const its = await homeIn(copy, task, tried, one);
    const own = usable(findSkills({ home: its, folders: [], project: pathsOf(its, real(copy.project)), user: undefined })).map((skill) => readFileSync(skill.path, 'utf8')).join('\n');
    const session = setup.open({ home: its, by, project: copy.project, outer: home.root, shut: shutTo(copy, task, tried, its), again: { session: task.session, turn: task.turn, ...(one === undefined ? {} : { with: one.fingerprint }) } });
    atWork.add(its);
    const ended = new AbortController();
    const stop = (): void => {
      session.stop();
      ended.abort();
    };
    signal.addEventListener('abort', stop, { once: true });
    const late = afterAwake(RUN_MS, stop);
    try {
      session.setBudget(Math.min(PURSE.most, Math.max(PURSE.least, task.was.tokens * PURSE.times)));
      if (!signal.aborted) await over(session, moved(task.words, task.names, copy.project), ended.signal);
    } finally {
      clearInterval(late);
      signal.removeEventListener('abort', stop);
      await session.close();
      if (await keepRecords(its, home, setup.session)) atWork.delete(its);
    }
    /** The record of one, wherever it is by now. */
    const recordOf = (id: string): SessionFolder | undefined => [runsOf(home, setup.session), its].map((one) => sessionFolder(one, id)).find((one) => existsSync(one.records));
    const { lines } = readRecord(recordOf(session.id) ?? sessionFolder(its, session.id));
    const members = lines.flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []));
    const others = [...new Set(members)].flatMap((id) => recordOf(id) ?? []).map((folder) => readRecord(folder).lines);
    const all = [lines, ...others];
    const last = outcomes(lines).at(-1);
    const why = lines.findLast((line) => line.kind === 'turn-end');
    const back = all.flat().flatMap((line) => (line.kind === 'result' ? [line.text ?? '', ...(line.parts ?? []).map((part) => (part.type === 'text' ? part.text : ''))] : [])).join('\n');
    // By the whole name of its folder: another's may begin with it.
    const itsFolder = one === undefined ? undefined : new RegExp(`skills/${asPattern(basename(one.folder))}(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}_])`, 'u');
    return {
      id: session.id,
      count: countOf(lines, others.flat().reduce((sum, line) => sum + (line.kind === 'model' ? tokensOf(line) : 0), 0)),
      opened: itsFolder !== undefined && all.flat().some((line) => line.kind === 'call' && ((text) => itsFolder.test(text) && /skill\.md/i.test(text))(JSON.stringify(line.args ?? {}).replaceAll('\\\\', '/'))),
      refused: all.flatMap(refusedIn),
      had: tried.flatMap((other) => ((lines) => (other === one || lines.length === 0 ? [] : [{ name: other.name, lines }]))(linesOf(other).filter((line) => back.includes(line) && !own.includes(line)))),
      strayed: all.flat().some((line) => line.kind === 'call' && JSON.stringify(line.args ?? {}).replaceAll('\\\\', '\\').search(naming([task.project, real(task.project)])) >= 0),
      ...(last?.ended === 'failed' ? { failed: (why?.kind === 'turn-end' ? why.error : undefined) ?? 'it did not answer' } : {}),
    };
  };

  const doing = async ({ session, turn, with: given, times, unrelated }: { readonly session: string; readonly turn: number; readonly with: readonly string[]; readonly times: number; readonly unrelated: boolean }, ctx: HandContext): Promise<HandResult> => {
    const by = setup.model();
    if (rulesNow(home).problem !== undefined) throw new Not('the person\'s rules cannot be read now, and what they forbid is not known');
    const task = taskOf(session, turn);
    const tried: Candidate[] = [];
    for (const one of given) tried.push(await candidateOf(one, task, ctx));
    if (new Set(tried.map((one) => basename(one.folder))).size < tried.length) throw new Not('two of the skills have folders of one name');
    // In a session where each command waits for the person's yes, so does all of this, once.
    const decision = await setup.lock.check({ kind: 'run', command: `sccode call growth.redo '${JSON.stringify({ session, turn, with: given, times, ...(unrelated ? { unrelated } : {}) })}'`, unconfined: false, ...(setup.unasked === true ? { shell: { cwd: setup.project, dialect: 'posix' as const }, library: true as const } : {}) }, ctx.signal);
    await ctx.gate(toGate(decision));
    if (!decision.allow) throw new Not(decision.note ?? 'it is not allowed now');
    const copy = await asItWas({ home, run: setup.run, project: task.project, ...task.then, asks: setup.session, ...(setup.person === undefined ? {} : { person: setup.person }) });
    try {
      const sides: readonly (Candidate | undefined)[] = [undefined, ...tried];
      const went = new Map<Candidate | undefined, Went[]>(sides.map((side) => [side, []]));
      const notes = new Set([...task.notes, ...tried.flatMap(({ name, left }) => (left.length === 0 ? [] : [`links of ${name} that lead out of its folder, or to a file that holds keys, are not there: ${firstOf(left, ', ')}`]))]);
      let failed = 0;
      let why = '';
      let short = false;
      // Taken in turns, the other way about each time: what changes meanwhile, on the computer or with the service, falls on all alike.
      const order = Array.from({ length: times }, (_, n) => (n % 2 === 0 ? sides : [...sides].reverse())).flat();
      for (const [n, side] of order.entries()) {
        if (!setup.canSpend()) {
          short = true;
          break;
        }
        ctx.live(`${String(n + 1)} of ${String(order.length)}: ${side === undefined ? 'without' : `with ${side.name}`}\n`);
        const run = await inTurn(ctx.signal, async () => {
          for (const note of await layOut(copy, task, tried, ctx.signal)) notes.add(note);
          const its = await runOnce(copy, task, tried, side, by, ctx.signal);
          if (its.had.length === 0 || ctx.signal.aborted) return its;
          // A line the project has as well was no secret: looked for in it as it was, not as the run left it.
          await layOut(copy, task, tried, ctx.signal);
          const theirs = async (lines: readonly string[]): Promise<boolean> => (await Promise.all(lines.map((line) => copy.holds(line)))).every(Boolean);
          const had = await Promise.all(its.had.map(async (one) => ((await theirs(one.lines)) ? [] : [one])));
          return { ...its, had: had.flat() };
        });
        if (ctx.signal.aborted) throw new Not('stopped: nothing was compared');
        // Out of the purse of the session that asked, not of its own: it says nothing of the skill.
        if (run.count.unfinished === true && !setup.canSpend()) short = true;
        else if (run.had.length > 0) for (const { name } of run.had) notes.add(`a run without ${name} had read it, and does not count${side === undefined ? '' : `: one with ${side.name}`}`);
        else if (run.failed === undefined) {
          went.get(side)!.push(run);
          if (run.strayed) notes.add(`a run ${side === undefined ? 'without' : `with ${side.name}`} named the project itself, as it is now`);
        }
        else {
          failed += 1;
          why = cut(run.failed, 200);
          if (failed >= MOST_FAILED) break;
        }
        if (short) break;
      }
      if (short) notes.add('this session has nothing left to spend: not all runs were done');
      // What was done by then stands: it is paid for.
      const some = went.get(undefined)!.length > 0 && tried.some((one) => went.get(one)!.length > 0);
      if (failed >= MOST_FAILED && !some) throw new Not(`the model service failed in ${String(failed)} runs: ${why}`);
      if (failed > 0) notes.add(`the model service failed in ${failed === 1 ? 'a run, which does not count' : `${String(failed)} runs, and no more were done`}: ${why}`);
      const { size } = copy.unread;
      if (size > 0) notes.add(`${String(size)} that could not be copied ${size === 1 ? 'is' : 'are'} not there: ${firstOf([...copy.unread].sort(), ', ')}`);
      return answerOf(task, tried, went, unrelated, by.speaking, [...notes]);
    } finally {
      await copy.remove().catch(() => undefined);
    }
  };

  const answerOf = (task: Task, tried: readonly Candidate[], went: ReadonlyMap<Candidate | undefined, readonly Went[]>, unrelated: boolean, model: string | undefined, notes: readonly string[]): HandResult => {
    const without = went.get(undefined)!;
    const at = now().toISOString();
    /** What came of each, in words. */
    const verdicts: string[] = [];
    const lines = tried.map((one): RedoneLine => {
      const its = went.get(one)!;
      const opened = its.some((run) => run.opened);
      const { came, why, open } = judgeRedo(without.map((run) => run.count), its.map((run) => run.count), { opened, other: unrelated });
      const words = cut(task.words, 500);
      verdicts.push(`${open === true ? '' : `${came}: `}${why.join('; ')}`);
      return { at, skill: { name: one.name, fingerprint: one.fingerprint }, task: { words, session: task.session, turn: task.turn, ...(opened && !unrelated ? {} : { other: true as const }), without: without.map((run) => run.count), with: its.map((run) => run.count), came }, why, ...(model === undefined ? {} : { model }), by: setup.session, runs: { without: without.map((run) => run.id), with: its.map((run) => run.id) } };
    });
    const done = lines.filter((line) => line.task.without.length > 0 && line.task.with.length > 0);
    for (const line of done) keep(home, line);
    const refused = [...new Set([...went.values()].flat().flatMap((run) => run.refused))];
    const runs = (all: readonly Went[], skill = false): string => (all.length === 0 ? 'no run' : all.map((run) => `${told(run.count)}${skill ? (run.opened ? ', opened' : ', not opened') : ''}`).join('; '));
    const text = [
      `"${cut(task.words.replace(/\s+/g, ' '), 200)}" (turn ${String(task.turn)} of ${task.session}; as it went then: ${told(task.was)})`,
      `without: ${runs(without)}`,
      ...tried.map((one, n) => `with ${one.name}: ${runs(went.get(one)!, true)}\n  ${verdicts[n]!}`),
      ...(refused.length === 0 ? [] : [`refused in the copies, so not done again: ${firstOf(refused, ' | ')}`]),
      ...notes,
    ].join('\n');
    return { ok: done.length > 0, text, data: lines } as HandResult;
  };

  const hand: Hand = {
    name: 'growth.redo',
    description: 'Redoes an earlier turn\'s task in project copies, with and without a skill. The copies are the project as it stood then; steps, tokens and tests are compared, and kept for that version of the skill.',
    parameters: {
      type: 'object',
      properties: {
        session: { type: 'string' },
        turn: { type: 'integer' },
        with: { type: ['string', 'array'], description: 'A folder with a SKILL.md, anywhere; or up to four.' },
        times: { type: 'integer', description: 'Runs a side, 1 to 3; 2 by default. 1 is not judged.' },
        unrelated: { type: 'boolean', description: 'true: a task the skill is not about, to see that it does no harm there. It comes out the same or worse, never better.' },
      },
      required: ['session', 'turn', 'with'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const { session, turn, with: skills, times = TIMES, unrelated } = raw as { session?: unknown; turn?: unknown; with?: unknown; times?: number; unrelated?: unknown };
      const given = typeof skills === 'string' ? [skills] : skills;
      if (typeof session !== 'string' || typeof turn !== 'number' || !Array.isArray(given) || given.length === 0 || given.length > MOST_SKILLS || !given.every((one) => typeof one === 'string' && one !== '')) return { ok: false, text: 'Give session, turn, and with: the folder of a skill, or up to four.' };
      if (!Number.isInteger(times) || times < 1 || times > MOST_TIMES) return { ok: false, text: `times is 1 to ${String(MOST_TIMES)}.` };
      const signal = AbortSignal.any([ctx.signal, closed.signal]);
      const work = doing({ session, turn, with: given as string[], times, unrelated: unrelated === true }, { ...ctx, signal });
      const quiet = work.catch(() => undefined);
      working.add(quiet);
      void quiet.then(() => working.delete(quiet));
      try {
        return await work;
      } catch (error) {
        if (error instanceof Not) return { ok: false, text: `Not done again: ${error.message}.`.replace(/\.\.$/, '.') };
        return { ok: false, text: `Not done again: ${signal.aborted ? 'stopped' : error instanceof Error ? error.message : String(error)}.` };
      }
    },
  };

  return {
    hand,
    spentSince: (at) => spentBy(runsOf(home, setup.session), at, true) + [...atWork].reduce((sum, its) => sum + spentBy(its, at, false), 0),
    async close() {
      closed.abort();
      await Promise.all(working);
    },
  };
}
