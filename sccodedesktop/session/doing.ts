/**
 * What a session is doing now, for the workbench: the turn it is at and since when, its latest step, what it reached
 * for (files, commands, pages, services) and used in it, the files it has changed, how far its list and its goal are,
 * its members and background commands. Read from the record as it grows — only the lines added since the last look — so
 * a long session costs no more to follow than a short one. Of a turn that is over: `went.ts`.
 */

import { waitedFor, type JobView } from '@sccode/hands';
import { paidFor, type Line, type TurnBy } from '@sccode/home/format';

import { goesByItself, type Goal } from './goal.ts';
import type { Session } from './session.ts';
import { itemsOf, todoIn } from './todo.ts';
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
  /** How it ended; absent while it runs. */
  readonly ok?: boolean;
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
}

export interface Doing {
  /** The turn under way; none between turns. */
  readonly turn?: { readonly n: number; readonly by: TurnBy; readonly since: string };
  /** With no turn in the record, it is at one all the same: what begins or closes a turn is under way, such as the picture of the project's files. */
  readonly between?: true;
  readonly step?: DoingStep;
  /** What it reached for in this turn, itself or from a script of its own, in the order it first did. */
  readonly did?: Reaches;
  /** The latest of all of these, in the order they began. */
  readonly lately?: readonly DoneStep[];
  /** Tokens of its own questions in this turn. */
  readonly used?: Uses;
  /**
   * Files the hands changed in this turn, its members' at work included, at most `FILES`. Not from the snapshots: those
   * show the whole project, with what another session at work in it changed meanwhile.
   */
  readonly files?: readonly string[];
  readonly todo?: DoingTodo;
  readonly goal?: { readonly text: string; readonly state: Goal['state']; readonly budget: Goal['budget']; readonly used: { readonly turns: number; readonly minutes: number; readonly tokens: number }; /** Seconds it was worked on before this turn. */ readonly worked: number; readonly resumeAt?: string };
  /** `used`: tokens in this turn, by the member's session. */
  readonly members?: { readonly working: number; readonly all: number; readonly used?: Readonly<Record<string, number>> };
  /** What the person lets it use in all, and what is used of that, its members' counted in. */
  readonly budget?: { readonly tokens: number; readonly spent: number };
  /** Background commands running now; `behind`: the one that has run longest. */
  readonly jobs?: number;
  readonly behind?: { readonly command: string; readonly began: string };
  /** A turn cut off goes on by itself then: the person set it to (`cutoff.ts`). */
  readonly resumeAt?: string;
}

const CHARACTERS = 200;
const FILES = 200;
/** So many of its latest steps of each kind. */
const LATELY = 3;

const cut = (text: string): string => (text.length > CHARACTERS ? `${text.slice(0, CHARACTERS - 1)}…` : text);

function shortened(args: unknown): DoingStep['args'] {
  const short: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries((args ?? {}) as Record<string, unknown>)) {
    if (typeof value === 'string') short[name] = cut(value);
    else if (typeof value === 'number' || typeof value === 'boolean') short[name] = value;
  }
  return short;
}

const listed = (items: NonNullable<ReturnType<typeof itemsOf>>): DoingTodo => {
  const done = items.filter((item) => item.state === 'done').length;
  const now = items.find((item) => item.state === 'doing') ?? items.find((item) => item.state === 'todo');
  return { done, all: items.length, ...(now === undefined ? {} : { now: now.text }) };
};

/** The latest of them, those that still run before any that have ended. */
function latest(steps: readonly DoneStep[]): readonly DoneStep[] {
  if (steps.length <= LATELY) return steps;
  const ended = steps.findIndex((one) => one.ok !== undefined);
  return steps.toSpliced(Math.max(0, ended), 1);
}

/** What was reached for, call by call. */
export function reaching(): { readonly call: (line: Extract<Line, { kind: 'call' }>) => void; readonly result: (line: Extract<Line, { kind: 'result' }>) => void; readonly now: () => Reaches; readonly lately: () => readonly DoneStep[] } {
  let did: Reaches = {};
  let all: readonly DoneStep[] = [];
  return {
    call({ id, tool, args }) {
      const reach = reachOf(tool);
      if (reach === undefined) return;
      const had = did[reach] ?? { counts: {}, lately: [] };
      const verb = verbOf(tool);
      const one = { id, tool, args: shortened(args) };
      did = { ...did, [reach]: { counts: { ...had.counts, [verb]: (had.counts[verb] ?? 0) + 1 }, lately: latest([...had.lately, one]) } };
      all = latest([...all, one]);
    },
    result({ call, ok }) {
      for (const [reach, { counts, lately }] of Object.entries(did)) if (lately.some((one) => one.id === call)) did = { ...did, [reach]: { counts, lately: lately.map((one) => (one.id === call ? { ...one, ok } : one)) } };
      if (all.some((one) => one.id === call)) all = all.map((one) => (one.id === call ? { ...one, ok } : one));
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

/** Follows one record: call it with the record's lines, whenever; it reads those it has not seen. */
export function follow(): (lines: readonly Line[]) => Pick<Doing, 'turn' | 'step' | 'did' | 'lately' | 'used' | 'files' | 'todo'> {
  let taken = 0;
  let turn: Doing['turn'];
  let step: DoingStep | undefined;
  let did = reaching();
  let used: Uses | undefined;
  let files: readonly string[] = [];
  let todo: DoingTodo | undefined;
  /** A list just given, until its call says it was shown. */
  let given: { readonly call: string; readonly items: NonNullable<ReturnType<typeof itemsOf>> } | undefined;
  return (lines) => {
    for (; taken < lines.length; taken += 1) {
      const line = lines[taken]!;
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
      } else if (line.kind === 'call') {
        did.call(line);
        if (line.parent !== undefined) continue;
        const items = line.tool === 'todo' ? itemsOf(line.args) : undefined;
        if (items !== undefined) given = { call: line.id, items };
        else if (line.tool !== 'todo') step = { tool: line.tool, args: shortened(line.args) };
      } else if (line.kind === 'result') {
        did.result(line);
        const more = (line.changed ?? []).flatMap(({ path }) => (files.includes(path) ? [] : [path]));
        if (more.length > 0) files = [...files, ...new Set(more)].slice(0, FILES);
        if (line.call !== given?.call) continue;
        if (line.ok) todo = given.items.length === 0 ? undefined : listed(given.items);
        given = undefined;
      } else if (line.kind === 'undo') {
        // Another branch: the list that stands there.
        const there = todoIn(transcript(lines.slice(0, taken + 1)));
        todo = there === undefined ? undefined : listed([...there.items]);
      }
    }
    const reached = did.now();
    return {
      ...(turn === undefined
        ? {}
        : { turn, ...(step === undefined ? {} : { step }), ...(Object.keys(reached).length === 0 ? {} : { did: reached, lately: did.lately() }), ...(used === undefined ? {} : { used }), ...(files.length === 0 ? {} : { files }) }),
      ...(todo === undefined ? {} : { todo }),
    };
  };
}

/**
 * Whether something of an open session goes on without the person: its turn, a member's, a goal between its turns or
 * waiting for the model service, a turn set to go on at its time, a command whose end is waited for (`waitedFor`). Not what
 * waits for them (`asked`: who of it has a question before them, itself as undefined), nor a command left running that
 * may never end, such as a server.
 */
export function goesOn(session: Session, asked: ReadonlySet<string | undefined>): boolean {
  const goal = session.goal();
  if (session.running ? !asked.has(undefined) : goesByItself(goal) || session.goesOnAt() !== undefined) return true;
  return session.members().some((member) => member.working && !asked.has(member.name)) || session.jobList().some(waitedFor);
}

/** What an open session is doing; undefined when nothing is under way in it. */
export function doingOf(session: Session, followed: ReturnType<typeof follow>): Doing | undefined {
  const { turn, step, did, lately, used, files = [], todo } = followed(session.lines());
  const goal = session.goal();
  const waits = goesByItself(goal);
  const jobs = session.jobs();
  const behind = jobs === 0 ? undefined : session.jobList().reduce<JobView | undefined>((found, one) => (one.ended !== undefined || (found !== undefined && found.began <= one.began) ? found : one), undefined);
  const resumeAt = session.goesOnAt();
  const members = session.members();
  const working = members.filter((member) => member.working).length;
  if (!session.running && jobs === 0 && !waits && working === 0 && resumeAt === undefined) return undefined;
  const use = session.goalUse();
  const spent = turn === undefined ? {} : session.membersSpent(turn.since);
  const { all: whole, limit } = session.spent();
  const changed = [...new Set([...files, ...members.flatMap((member) => (member.working ? member.edited : []))])].slice(0, FILES);
  return {
    ...(turn === undefined ? (session.running ? { between: true as const } : {}) : { turn }),
    ...(step === undefined ? {} : { step }),
    ...(did === undefined ? {} : { did }),
    ...(lately === undefined ? {} : { lately }),
    ...(used === undefined ? {} : { used }),
    ...(changed.length === 0 ? {} : { files: changed }),
    ...(todo === undefined ? {} : { todo }),
    ...(goal === undefined || use === undefined || !waits ? {} : { goal: { text: goal.text, state: goal.state, budget: goal.budget, used: { turns: use.turns, minutes: use.minutes, tokens: use.tokens }, worked: Math.max(0, Math.round(use.minutes * 60 - (turn === undefined ? 0 : (Date.now() - Date.parse(turn.since)) / 1000))), ...(goal.resumeAt === undefined ? {} : { resumeAt: goal.resumeAt }) } }),
    ...(members.length === 0 ? {} : { members: { working, all: members.length, ...(Object.keys(spent).length === 0 ? {} : { used: spent }) } }),
    ...(limit === undefined ? {} : { budget: { tokens: limit, spent: whole } }),
    ...(jobs === 0 ? {} : { jobs, ...(behind === undefined ? {} : { behind: { command: cut(behind.command), began: behind.began } }) }),
    ...(resumeAt === undefined ? {} : { resumeAt }),
  };
}
