/**
 * What a session is doing now, for the workbench: the turn it is at and since when, its latest step, what it reached
 * for (files, commands, pages, services) and used in it, the files it has changed, how far its list and its goal are,
 * its members and background commands. Read from the record as it grows — only the lines added since the last look — so
 * a long session costs no more to follow than a short one. Of a turn that is over: `went.ts`.
 */

import { waitedFor, type JobView } from '@sccode/hands';
import { telling } from '@sccode/hands/telling';
import { paidFor, type Line, type TurnBy } from '@sccode/home/format';

import { goesByItself, type Goal, type NextGoal } from './goal.ts';
import { answered, metersFrom, noAnswers, type Answers, type Meters } from './meters.ts';
import { personIn, saidOf, saying, type PersonSaid } from './personsaid.ts';
import type { Awaited, Session } from './session.ts';
import { cameOf, wordsOfResult, type Came } from './stepcounts.ts';
import { itemsOf, todoIn, type TodoItem } from './todo.ts';
import { transcript } from './transcript.ts';
import { reachOf, verbOf, type Reach, type Verb } from './words.ts';

/** A step as a face says it (`words.ts`): the tool, and its arguments cut short. */
export interface DoingStep {
  readonly tool: string;
  readonly args: Readonly<Record<string, string | number | boolean>>;
}

/** One of its latest steps, by the call's name in the record. */
export interface DoneStep extends DoingStep {
  readonly id: string;
  /** When it began: once the lock let it through. */
  readonly began?: string;
  /** How it ended; absent while it runs. */
  readonly ok?: boolean;
  /** How long it took. */
  readonly ms?: number;
  /** It goes on in the background. */
  readonly job?: true;
  readonly came?: Came;
}
/** What was reached for of one kind: how often each was done, and the latest of them, the newest last. */
export interface Reached {
  readonly counts: Readonly<Partial<Record<Verb, number>>>;
  readonly lately: readonly DoneStep[];
}
export type Reaches = Readonly<Partial<Record<Reach, Reached>>>;

/** Tokens: read anew (kept in the cache with them), read from the cache, written. */
export interface Uses {
  readonly read: number;
  readonly cached: number;
  readonly written: number;
}

export interface DoingTodo {
  readonly done: number;
  readonly all: number;
  readonly now?: string;
  /** Those around the one it is at, as they stand in the list. */
  readonly near?: readonly TodoItem[];
}

/** What its latest answers said of the model service. */
export interface ToldOf {
  /** The connection that answered last, by its name. */
  readonly model: string;
  /** When each of the latest answers came, and how long it was waited for, in ms; the newest last. */
  readonly waits: readonly (readonly [at: number, ms: number])[];
  /** Tokens per second each of the latest was written with. */
  readonly speeds: readonly number[];
}

export interface Doing {
  /** The turn under way; none between turns. */
  readonly turn?: { readonly n: number; readonly by: TurnBy; readonly since: string };
  /** It is one that sccode learns in, and who began that: `app`, sccode by itself. */
  readonly learns?: 'app' | 'person';
  /** With no turn in the record, it is at one all the same: what begins or closes a turn is under way, such as the picture of the project's files. */
  readonly between?: true;
  /** What the person said to it last, whatever turn that was in; not there when nothing of theirs is known. */
  readonly person?: PersonSaid;
  readonly step?: DoingStep;
  /** What it reached for in this turn, itself or from a script of its own, in the order it first did. */
  readonly did?: Reaches;
  /** The latest of all of these, in the order they began. */
  readonly lately?: readonly DoneStep[];
  /** Tokens of its own questions in this turn. */
  readonly used?: Uses;
  /** How full its context is, how soon and how fast its model answers (`meters.ts`); there once a model has answered it. */
  readonly meters?: Meters & ToldOf;
  /**
   * Files the hands changed in this turn, its members' at work included, at most `FILES`. Not from the snapshots: those
   * show the whole project, with what another session at work in it changed meanwhile.
   */
  readonly files?: readonly string[];
  readonly todo?: DoingTodo;
  readonly goal?: { readonly text: string; readonly state: Goal['state']; readonly budget: Goal['budget']; readonly used: { readonly turns: number; readonly minutes: number; readonly tokens: number }; /** Seconds it was worked on before this turn. */ readonly worked: number; readonly resumeAt?: string };
  /** `used`: tokens in this turn, by the member's session. */
  readonly members?: { readonly working: number; readonly all: number; readonly used?: Readonly<Record<string, number>> };
  /** The person's servers it is joined to, by name (`servers.ts`). */
  readonly servers?: readonly string[];
  /** What the person lets it use in all, and what is used of that, its members' counted in. */
  readonly budget?: { readonly tokens: number; readonly spent: number };
  /** Background commands running now, its members' among them; `behind`: the one that has run longest. */
  readonly jobs?: number;
  readonly behind?: { readonly command: string; readonly began: string };
  /** No turn runs, and the next begins by itself once these have ended. */
  readonly awaits?: Awaited;
  /** A turn cut off goes on by itself then: the person set it to (`cutoff.ts`). */
  readonly resumeAt?: string;
}

const CHARACTERS = 200;
const FILES = 200;
/** So many of its latest steps of each kind, and of all of them. */
const [LATELY, LATEST] = [3, 5];
/** So many of the list are told, so many of them before the one it is at. */
const [NEAR, BEFORE] = [6, 2];
/** So many of its latest answers are told by how long they were waited for, and by how fast they were written. */
const [WAITS, SPEEDS] = [20, 27];

const cut = (text: string): string => (text.length > CHARACTERS ? `${text.slice(0, CHARACTERS - 1)}…` : text);
/** A long command from what it does on: what makes ready for it may be all there is room for. */
const cutCommand = (command: string): string => cut(command.length > CHARACTERS ? telling(command) : command);

function shortened(args: unknown): DoingStep['args'] {
  const short: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries((args ?? {}) as Record<string, unknown>)) {
    if (typeof value === 'string') short[name] = name === 'command' ? cutCommand(value) : cut(value);
    else if (typeof value === 'number' || typeof value === 'boolean') short[name] = value;
  }
  return short;
}

const listed = (items: NonNullable<ReturnType<typeof itemsOf>>): DoingTodo => {
  const done = items.filter((item) => item.state === 'done').length;
  const now = items.find((item) => item.state === 'doing') ?? items.find((item) => item.state === 'todo');
  const from = Math.max(0, Math.min((now === undefined ? items.length : items.indexOf(now)) - BEFORE, items.length - NEAR));
  return { done, all: items.length, ...(now === undefined ? {} : { now: now.text }), near: items.slice(from, from + NEAR) };
};

/** The latest of them, those that still run before any that have ended. */
function latest(steps: readonly DoneStep[], most = LATELY): readonly DoneStep[] {
  if (steps.length <= most) return steps;
  const ended = steps.findIndex((one) => one.ok !== undefined);
  return steps.toSpliced(Math.max(0, ended), 1);
}

/** What was reached for, line by line of a turn. */
export function reaching(): { readonly line: (line: Line) => void; readonly now: () => Reaches; readonly lately: () => readonly DoneStep[] } {
  let did: Reaches = {};
  let all: readonly DoneStep[] = [];
  /** What those under way were given, whole. */
  const given = new Map<string, unknown>();
  const known = (id: string, more: Partial<DoneStep>): void => {
    const its = (steps: readonly DoneStep[]): readonly DoneStep[] => steps.map((one) => (one.id === id ? { ...one, ...more } : one));
    did = Object.fromEntries(Object.entries(did).map(([reach, { counts, lately }]) => [reach, { counts, lately: its(lately) }]));
    all = its(all);
  };
  return {
    line(line) {
      if (line.kind === 'call') {
        const { id, tool, args, at } = line;
        const reach = reachOf(tool);
        if (reach === undefined) return;
        given.set(id, args);
        const had = did[reach] ?? { counts: {}, lately: [] };
        const verb = verbOf(tool);
        const one = { id, tool, args: shortened(args), began: at };
        did = { ...did, [reach]: { counts: { ...had.counts, [verb]: (had.counts[verb] ?? 0) + 1 }, lately: latest([...had.lately, one]) } };
        all = latest([...all, one], LATEST);
      } else if (line.kind === 'gate') {
        if (given.has(line.call)) known(line.call, { began: line.at });
      } else if (line.kind === 'result' && given.has(line.call)) {
        const { call, ok, ms, job } = line;
        const { tool } = [...all, ...Object.values(did).flatMap(({ lately }) => lately)].find((one) => one.id === call) ?? {};
        const came = tool === undefined || !ok ? undefined : cameOf(tool, given.get(call), wordsOfResult(line));
        given.delete(call);
        known(call, { ok, ...(ms === undefined ? {} : { ms }), ...(job === undefined ? {} : { job }), ...(came === undefined ? {} : { came }) });
      }
    },
    now: () => did,
    lately: () => all,
  };
}

const NO_USE: Uses = { read: 0, cached: 0, written: 0 };
export function usedWith(had: Uses | undefined, line: Extract<Line, { kind: 'model' }>): Uses {
  const { read, cached, written } = had ?? NO_USE;
  const all = paidFor(line);
  return { read: read + (all.in ?? 0) + (all.cacheWrite ?? 0), cached: cached + (all.cacheRead ?? 0), written: written + (all.out ?? 0) };
}

/** By its connection alone: `main (deep-1)` is `main`. */
const named = ({ standIn, asked, model }: Extract<Line, { kind: 'model' }>): string | undefined => (standIn?.by ?? asked)?.replace(/ \([^()]*\)$/, '') ?? model;
function toldWith(had: ToldOf | undefined, line: Extract<Line, { kind: 'model' }>): ToldOf | undefined {
  const model = named(line) ?? had?.model;
  if (model === undefined) return had;
  const { firstMs = 0, ms = 0, out = 0 } = line;
  const speed = line.estimated === true || ms - firstMs < 50 ? 0 : Math.round((out / (ms - firstMs)) * 1000);
  const { waits, speeds } = had ?? { waits: [], speeds: [] };
  return {
    model,
    waits: line.firstMs === undefined ? waits : [...waits, [Date.parse(line.at), Math.round(firstMs)] as const].slice(-WAITS),
    speeds: speed === 0 ? speeds : [...speeds, speed].slice(-SPEEDS),
  };
}

/** Follows one record: call it with the record's lines, whenever; it reads those it has not seen. `next`: the goal that waits for the turn at work, which the record does not have yet. */
export function follow(): (lines: readonly Line[], next?: NextGoal) => Pick<Doing, 'turn' | 'person' | 'step' | 'did' | 'lately' | 'used' | 'files' | 'todo'> & { readonly answers: Answers; readonly told?: ToldOf } {
  let taken = 0;
  let turn: Doing['turn'];
  let step: DoingStep | undefined;
  let did = reaching();
  let used: Uses | undefined;
  let files: readonly string[] = [];
  let todo: DoingTodo | undefined;
  /** A list just given, until its call says it was shown. */
  let given: { readonly call: string; readonly items: NonNullable<ReturnType<typeof itemsOf>> } | undefined;
  const answers = noAnswers();
  let told: ToldOf | undefined;
  const said = saying();
  return (lines, next) => {
    for (; taken < lines.length; taken += 1) {
      const line = lines[taken]!;
      said.line(line);
      did.line(line);
      answered(answers, line);
      if (line.kind === 'turn-start') {
        turn = { n: line.n, by: line.by, since: line.at };
        step = undefined;
        did = reaching();
        used = undefined;
        files = [];
        // All done is gone with the turn that finished it (`todo.ts`).
        if (todo !== undefined && todo.done === todo.all) todo = undefined;
      } else if (line.kind === 'turn-end') {
        turn = undefined;
        step = undefined;
      } else if (line.kind === 'model') {
        used = usedWith(used, line);
        told = toldWith(told, line);
      } else if (line.kind === 'call') {
        if (line.parent !== undefined) continue;
        const items = line.tool === 'todo' ? itemsOf(line.args) : undefined;
        if (items !== undefined) given = { call: line.id, items };
        else if (line.tool !== 'todo') step = { tool: line.tool, args: shortened(line.args) };
      } else if (line.kind === 'result') {
        const more = (line.changed ?? []).flatMap(({ path }) => (files.includes(path) ? [] : [path]));
        if (more.length > 0) files = [...files, ...new Set(more)].slice(0, FILES);
        if (line.call !== given?.call) continue;
        if (line.ok) todo = given.items.length === 0 ? undefined : listed(given.items);
        given = undefined;
      } else if (line.kind === 'undo') {
        // Another branch: the list that stands there, and the words said there.
        const upTo = lines.slice(0, taken + 1);
        const stands = transcript(upTo);
        const there = todoIn(stands);
        todo = there === undefined ? undefined : listed([...there.items]);
        said.back(personIn(upTo, stands.turns));
      }
    }
    said.next(next);
    const person = said.now();
    const reached = did.now();
    return {
      answers,
      ...(told === undefined ? {} : { told }),
      ...(person === undefined ? {} : { person }),
      ...(turn === undefined
        ? {}
        : { turn, ...(step === undefined ? {} : { step }), ...(Object.keys(reached).length === 0 ? {} : { did: reached, lately: did.lately() }), ...(used === undefined ? {} : { used }), ...(files.length === 0 ? {} : { files }) }),
      ...(todo === undefined ? {} : { todo }),
    };
  };
}

/** The background commands at work in a session: its own, and its members', whether those are at work themselves or not. */
export const commandsIn = (session: Session, members = session.members()): readonly JobView[] =>
  [...session.jobList(), ...members.flatMap((member) => session.at(member.session)?.jobList() ?? [])].filter((job) => job.ended === undefined);

/**
 * Whether something of an open session goes on without the person: its turn, a member's, a goal between its turns or
 * waiting for the model service, a turn set to go on at its time, a command whose end is waited for (`waitedFor`), a
 * member's too. Not what waits for them (`asked`: who of it has a question before them, itself as undefined), nor a
 * command left running that may never end, such as a server.
 */
export function goesOn(session: Session, asked: ReadonlySet<string | undefined>): boolean {
  const goal = session.goal();
  if (session.running ? !asked.has(undefined) : goesByItself(goal) || session.goesOnAt() !== undefined) return true;
  const members = session.members();
  return members.some((member) => member.working && !asked.has(member.name)) || commandsIn(session, members).some(waitedFor);
}

/** What an open session is doing; undefined when nothing is under way in it. */
export function doingOf(session: Session, followed: ReturnType<typeof follow>): Doing | undefined {
  const { turn, step, did, lately, used, files = [], todo, person, answers, told } = followed(session.lines(), session.goalNext());
  const goal = session.goal();
  const waits = goesByItself(goal);
  const awaits = session.awaits();
  const resumeAt = session.goesOnAt();
  const members = session.members();
  const working = members.filter((member) => member.working).length;
  const commands = commandsIn(session, members);
  const jobs = commands.length;
  const behind = commands.reduce<JobView | undefined>((found, one) => (found !== undefined && found.began <= one.began ? found : one), undefined);
  if (!session.running && jobs === 0 && !waits && working === 0 && resumeAt === undefined) return undefined;
  const use = session.goalUse();
  const spent = turn === undefined ? {} : session.membersSpent(turn.since);
  const { all: whole, limit } = session.spent();
  // On its way into the record, it is the last already.
  const spoken = session.spoken().findLast((one) => one.who === 'person');
  const saying = spoken === undefined ? undefined : saidOf(spoken.parts);
  const last = saying === undefined ? person : spoken!.joins ? { ...saying, waits: true as const } : saying;
  const joined = session.servers();
  const changed = [...new Set([...files, ...members.flatMap((member) => (member.working ? member.edited : []))])].slice(0, FILES);
  return {
    ...(turn === undefined ? (session.running ? { between: true as const } : {}) : { turn }),
    ...(session.learns === undefined ? {} : { learns: session.learns }),
    ...(last === undefined ? {} : { person: last }),
    ...(step === undefined ? {} : { step }),
    ...(did === undefined ? {} : { did }),
    ...(lately === undefined ? {} : { lately }),
    ...(used === undefined ? {} : { used }),
    ...(told === undefined ? {} : { meters: { ...metersFrom(answers, session.window()), ...told } }),
    ...(changed.length === 0 ? {} : { files: changed }),
    ...(todo === undefined ? {} : { todo }),
    ...(goal === undefined || use === undefined || !waits ? {} : { goal: { text: goal.text, state: goal.state, budget: goal.budget, used: { turns: use.turns, minutes: use.minutes, tokens: use.tokens }, worked: Math.max(0, Math.round(use.minutes * 60 - (turn === undefined ? 0 : (Date.now() - Date.parse(turn.since)) / 1000))), ...(goal.resumeAt === undefined ? {} : { resumeAt: goal.resumeAt }) } }),
    ...(members.length === 0 ? {} : { members: { working, all: members.length, ...(Object.keys(spent).length === 0 ? {} : { used: spent }) } }),
    ...(joined.length === 0 ? {} : { servers: joined }),
    ...(limit === undefined ? {} : { budget: { tokens: limit, spent: whole } }),
    ...(jobs === 0 ? {} : { jobs, ...(behind === undefined ? {} : { behind: { command: cutCommand(behind.command), began: behind.began } }) }),
    ...(awaits === undefined ? {} : { awaits }),
    ...(resumeAt === undefined ? {} : { resumeAt }),
  };
}
