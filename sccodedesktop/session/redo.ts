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
import { appendFileSync, constants, cpSync, existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { fromHome, inside, real, toGate, type Lock } from '@sccode/hands';
import { tokensOf, type Line, type SessionFact } from '@sccode/home/format';
import { endsWhole, farAt, listSessions, openHome, readRecord, rulesNow, sessionFolder, type Home, type Rule } from '@sccode/home/store';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';
import { outcomes } from '@sccode/ruler/outcomes';
import { judgeRedo, together, type Came, type RedoneTask, type RunCount } from '@sccode/ruler/redo';

import { asItWas, away, keepRecords, runsOf, type AsItWas } from './asitwas.ts';
import { projectNotesFile } from './prompt.ts';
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
/** What was kept of this version of a skill, oldest first; of all, without one. */
export function redone(home: Home, fingerprint?: string): RedoneLine[] {
  if (!existsSync(fileOf(home))) return [];
  return readFileSync(fileOf(home), 'utf8').split('\n').flatMap((text) => {
    try {
      const line = JSON.parse(text) as RedoneLine;
      return typeof line.skill.fingerprint === 'string' && Array.isArray(line.task.with) && (fingerprint === undefined || line.skill.fingerprint === fingerprint) ? [line] : [];
    } catch {
      return [];
    }
  });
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

/** Tells a skill's contents from any other's: its files by their names and bytes, whatever the folder is called. */
export function fingerprintOf(folder: string): string {
  const sum = createHash('sha256');
  let [files, bytes] = [0, 0];
  const take = (at: string): void => {
    for (const name of readdirSync(at).filter((one) => !NOT_ITS.has(one)).sort()) {
      const path = join(at, name);
      const its = lstatSync(path);
      if (its.isDirectory()) {
        take(path);
        continue;
      }
      if (!its.isFile() && !its.isSymbolicLink()) continue;
      const held = its.isFile() ? readFileSync(path) : Buffer.from(readlinkSync(path));
      if ((files += 1) > SKILL_FILES || (bytes += held.length) > SKILL_BYTES) throw new Error(`${folder} holds more than a skill does`);
      sum.update(`${relative(folder, path).split(sep).join('/')}\0${its.isFile() ? 'file' : 'link'}\0${String(held.length)}\0`).update(held);
    }
  };
  take(folder);
  return sum.digest('hex');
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

/** Opening the session of a run: all else is as the asking one has it. */
export interface RunOpening {
  readonly home: Home;
  readonly project: string;
  /** The home that one lies in. */
  readonly outer: string;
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
  /** The model that does it, as records name it. */
  readonly model: () => string | undefined;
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
/** Runs the model service failed in before it is given up. */
const MOST_FAILED = 2;

interface Candidate {
  readonly name: string;
  /** The folder it is given in, and its copy: what is tried stays the same whatever becomes of that one. */
  readonly folder: string;
  readonly kept: string;
  readonly fingerprint: string;
}
interface Task {
  readonly session: string;
  readonly turn: number;
  readonly words: string;
  readonly project: string;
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
}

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

const slashed = (path: string): string => path.split(sep).join('/');
/** Paths of the project named in a text lead to the same place in the copy. */
const moved = (text: string, from: readonly string[], to: string): string => from.reduce((all, one) => all.replaceAll(one, to).replaceAll(slashed(one), slashed(to)), text);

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
  /** Homes of runs at work: their records are not in the session's folder yet. */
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
    if (!existsSync(head.project)) throw new Not(`${head.project} is not there any more`);
    return {
      session,
      turn,
      words: its.words,
      project: head.project,
      was: countOf(lines.slice(lines.findIndex((line) => line.kind === 'turn-start' && line.n === turn), lines.findLastIndex((line) => line.kind === 'turn-end' && line.n === turn) + 1)),
      notes: [...(its.after === 0 ? [] : ['the words were said in the middle of a conversation: the runs have the words alone']), ...(its.interjected === 0 ? [] : [`the person said more while it ran (${String(its.interjected)} times): the runs have the first words alone`])],
      then: { at: its.at, store, tree: start.tree, ...(start.hidden === undefined ? {} : { hidden: start.hidden }) },
    };
  };

  const candidateOf = async (given: string, ctx: HandContext): Promise<Omit<Candidate, 'kept'>> => {
    const path = real(resolve(setup.project, fromHome(given)));
    const folder = basename(path).toUpperCase() === 'SKILL.MD' ? dirname(path) : path;
    const decision = await setup.lock.check({ kind: 'read', path: join(folder, 'SKILL.md') }, ctx.signal);
    if (!decision.allow) {
      await ctx.gate(toGate(decision));
      throw new Not(`${given} may not be read: ${decision.note ?? ''}`);
    }
    if (!existsSync(join(folder, 'SKILL.md'))) throw new Not(`there is no SKILL.md in ${folder}`);
    const { name, problem } = readSkill(join(folder, 'SKILL.md'));
    if (problem !== undefined) throw new Not(`${folder} is no skill that can be used: ${problem}`);
    try {
      return { name, folder, fingerprint: fingerprintOf(folder) };
    } catch (error) {
      throw new Not((error as Error).message);
    }
  };

  /** What a run knows: the home as it is now, but for the skills tried, and `one` of them. */
  const homeIn = async (place: string, copy: AsItWas, task: Task, tried: readonly Candidate[], one: Candidate | undefined): Promise<Home> => {
    const root = join(place, 'home');
    await away(root);
    const its = openHome(root, existsSync(home.seed) ? readFileSync(home.seed, 'utf8') : '');
    const names = [...new Set([task.project, real(task.project)])];
    for (const [from, to] of [[join(home.notes, 'person.md'), join(its.notes, 'person.md')], [join(home.notes, 'self.md'), join(its.notes, 'self.md')], [projectNotesFile(home, task.project), projectNotesFile(its, copy.project)]] as const) {
      if (existsSync(from)) writeFileSync(to, moved(readFileSync(from, 'utf8'), names, copy.project));
    }
    const kept = { recursive: true, dereference: true, mode: constants.COPYFILE_FICLONE };
    for (const skill of usable(findSkills({ home, folders: [], user: undefined }))) {
      if (skill.place !== 'home' || tried.some((other) => other.name === skill.name || other.folder === real(skill.folder))) continue;
      await cp(skill.folder, join(its.skills, relative(home.skills, skill.folder)), kept).catch(() => undefined);
    }
    if (one !== undefined) await cp(one.kept, join(its.skills, basename(one.folder)), kept);
    // What the person never lets happen, does not here; and what a run is not to do at all.
    const rules: Rule[] = [...rulesNow(home).rules.filter((rule) => 'deny' in rule), { deny: 'browse' } as Rule, ...(inside(place, task.project) ? [] : [{ deny: 'write', path: real(task.project) } as Rule])];
    writeFileSync(join(root, 'rules.json'), `${JSON.stringify({ rules }, null, 2)}\n`);
    return its;
  };

  /** Until its turn is over, and those that begin by themselves on what it left at work. */
  const over = async (session: Session, words: string, until: number): Promise<void> => {
    let end = session.send(words);
    for (;;) {
      await end;
      const ends = new Promise<void>((done) => {
        const off = session.on((event) => {
          if (event.kind !== 'turn' || event.running) return;
          off();
          done();
        });
      });
      const waits = session.running ? undefined : session.awaits();
      if (!session.running && waits === undefined) return;
      const left = Math.max(0, until - Date.now());
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<true>((done) => (timer = setTimeout(() => done(true), waits !== undefined && waits.members === 0 ? Math.min(LEFT_MS, left) : left)));
      const gaveUp = await Promise.race([ends, late]);
      clearTimeout(timer);
      if (gaveUp === true && !session.running) return;
      end = Promise.resolve({ reason: 'done' });
    }
  };

  const runOnce = async (copy: AsItWas, task: Task, tried: readonly Candidate[], one: Candidate | undefined, signal: AbortSignal): Promise<Went> => {
    const its = await homeIn(copy.place, copy, task, tried, one);
    const session = setup.open({ home: its, project: copy.project, outer: home.root, again: { session: task.session, turn: task.turn, ...(one === undefined ? {} : { with: one.fingerprint }) } });
    atWork.add(its);
    const stop = (): void => session.stop();
    signal.addEventListener('abort', stop, { once: true });
    const late = setTimeout(stop, RUN_MS);
    try {
      session.setBudget(Math.min(PURSE.most, Math.max(PURSE.least, task.was.tokens * PURSE.times)));
      if (!signal.aborted) await over(session, moved(task.words, [...new Set([task.project, real(task.project)])], copy.project), Date.now() + RUN_MS);
    } finally {
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
      await session.close();
      keepRecords(its, home, setup.session);
      atWork.delete(its);
    }
    const runs = runsOf(home, setup.session);
    const { lines } = readRecord(sessionFolder(runs, session.id));
    const members = lines.flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []));
    const others = [...new Set(members)].filter((id) => existsSync(sessionFolder(runs, id).records)).map((id) => readRecord(sessionFolder(runs, id)).lines);
    const all = [lines, ...others];
    const last = outcomes(lines).at(-1);
    const why = lines.findLast((line) => line.kind === 'turn-end');
    const names = `skills/${one === undefined ? '' : basename(one.folder)}`;
    return {
      id: session.id,
      count: countOf(lines, others.flat().reduce((sum, line) => sum + (line.kind === 'model' ? tokensOf(line) : 0), 0)),
      opened: one !== undefined && all.flat().some((line) => line.kind === 'call' && ((text) => text.includes(names) && /skill\.md/i.test(text))(JSON.stringify(line.args ?? {}).replaceAll('\\\\', '/'))),
      refused: all.flatMap(refusedIn),
      strayed: all.flat().some((line) => line.kind === 'call' && ((text) => [task.project, slashed(task.project)].some((path) => new RegExp(`${path.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\w.-])`).test(text)))(JSON.stringify(line.args ?? {}).replaceAll('\\\\', '\\'))),
      ...(last?.ended === 'failed' ? { failed: (why?.kind === 'turn-end' ? why.error : undefined) ?? 'it did not answer' } : {}),
    };
  };

  const doing = async ({ session, turn, with: given, times }: { readonly session: string; readonly turn: number; readonly with: readonly string[]; readonly times: number }, ctx: HandContext): Promise<HandResult> => {
    if (rulesNow(home).problem !== undefined) throw new Not('the person\'s rules cannot be read now, and what they forbid is not known');
    const task = taskOf(session, turn);
    const wanted: Omit<Candidate, 'kept'>[] = [];
    for (const one of given) wanted.push(await candidateOf(one, ctx));
    if (new Set(wanted.map((one) => basename(one.folder))).size < wanted.length) throw new Not('two of the skills have folders of one name');
    // In a session where each command waits for the person's yes, so does all of this, once.
    const decision = await setup.lock.check({ kind: 'run', command: `sccode call growth.redo '${JSON.stringify({ session, turn, with: given, times })}'`, unconfined: false, ...(setup.unasked === true ? { shell: { cwd: setup.project, dialect: 'posix' as const }, library: true as const } : {}) }, ctx.signal);
    await ctx.gate(toGate(decision));
    if (!decision.allow) throw new Not(decision.note ?? 'it is not allowed now');
    const copy = await asItWas({ home, run: setup.run, project: task.project, ...task.then, asks: setup.session, ...(setup.person === undefined ? {} : { person: setup.person }) });
    try {
      const tried = wanted.map((one): Candidate => ({ ...one, kept: join(copy.place, 'skills', basename(one.folder)) }));
      for (const one of tried) {
        cpSync(one.folder, one.kept, { recursive: true, filter: (path) => !NOT_ITS.has(basename(path)) });
        if (fingerprintOf(one.kept) !== one.fingerprint) throw new Not(`${one.folder} was changed just now`);
      }
      const sides: readonly (Candidate | undefined)[] = [undefined, ...tried];
      const went = new Map<Candidate | undefined, Went[]>(sides.map((side) => [side, []]));
      const notes = new Set(task.notes);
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
          for (const note of await copy.lay(ctx.signal)) notes.add(note);
          return runOnce(copy, task, tried, side, ctx.signal);
        });
        if (ctx.signal.aborted) throw new Not('stopped: nothing was compared');
        // Out of the purse of the session that asked, not of its own: it says nothing of the skill.
        if (run.count.unfinished === true && !setup.canSpend()) short = true;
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
      return answerOf(task, tried, went, [...notes]);
    } finally {
      await copy.remove().catch(() => undefined);
    }
  };

  const answerOf = (task: Task, tried: readonly Candidate[], went: ReadonlyMap<Candidate | undefined, readonly Went[]>, notes: readonly string[]): HandResult => {
    const without = went.get(undefined)!;
    const at = now().toISOString();
    const model = setup.model();
    const lines = tried.map((one): RedoneLine => {
      const its = went.get(one)!;
      const opened = its.some((run) => run.opened);
      const { came, why } = judgeRedo(without.map((run) => run.count), its.map((run) => run.count), opened);
      const words = cut(task.words, 500);
      return { at, skill: { name: one.name, fingerprint: one.fingerprint }, task: { words, session: task.session, turn: task.turn, ...(opened ? {} : { other: true as const }), without: without.map((run) => run.count), with: its.map((run) => run.count), came }, why, ...(model === undefined ? {} : { model }), by: setup.session, runs: { without: without.map((run) => run.id), with: its.map((run) => run.id) } };
    });
    const judged = lines.filter((line) => line.task.without.length > 0 && line.task.with.length > 0);
    for (const line of judged) keep(home, line);
    const refused = [...new Set([...went.values()].flat().flatMap((run) => run.refused))];
    const runs = (all: readonly Went[], skill = false): string => (all.length === 0 ? 'no run' : all.map((run) => `${told(run.count)}${skill ? (run.opened ? ', opened' : ', not opened') : ''}`).join('; '));
    const text = [
      `"${cut(task.words.replace(/\s+/g, ' '), 200)}" (turn ${String(task.turn)} of ${task.session}; as it went then: ${told(task.was)})`,
      `without: ${runs(without)}`,
      ...tried.map((one, n) => `with ${one.name}: ${runs(went.get(one)!, true)}\n  ${judged.includes(lines[n]!) ? `${lines[n]!.task.came}: ${lines[n]!.why.join('; ')}` : 'not compared'}`),
      ...(refused.length === 0 ? [] : [`refused in the copies, so not done again: ${refused.slice(0, 8).join(' | ')}${refused.length > 8 ? ` | and ${String(refused.length - 8)} more` : ''}`]),
      ...notes,
    ].join('\n');
    return { ok: judged.length > 0, text, data: lines } as HandResult;
  };

  const hand: Hand = {
    name: 'growth.redo',
    description: 'Does an earlier turn\'s task again in copies of its project, without a skill and with it. The copies are the project as it stood then; steps, tokens and tests are compared, and the comparison is kept for that version of the skill.',
    parameters: {
      type: 'object',
      properties: {
        session: { type: 'string' },
        turn: { type: 'integer' },
        with: { type: ['string', 'array'], description: 'A folder with a SKILL.md, anywhere; or up to four.' },
        times: { type: 'integer', description: 'Runs a side, 1 to 3; 2 by default.' },
      },
      required: ['session', 'turn', 'with'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const { session, turn, with: skills, times = TIMES } = raw as { session?: unknown; turn?: unknown; with?: unknown; times?: number };
      const given = typeof skills === 'string' ? [skills] : skills;
      if (typeof session !== 'string' || typeof turn !== 'number' || !Array.isArray(given) || given.length === 0 || given.length > MOST_SKILLS || !given.every((one) => typeof one === 'string' && one !== '')) return { ok: false, text: 'Give session, turn, and with: the folder of a skill, or up to four.' };
      if (!Number.isInteger(times) || times < 1 || times > MOST_TIMES) return { ok: false, text: `times is 1 to ${String(MOST_TIMES)}.` };
      const signal = AbortSignal.any([ctx.signal, closed.signal]);
      const work = doing({ session, turn, with: given as string[], times }, { ...ctx, signal });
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
