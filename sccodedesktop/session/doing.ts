/**
 * What a session is doing now, for the workbench: the turn it is at and since when, its latest step, the files it has
 * changed in it, how far its list and its goal are, its members and background commands. Read from the record as it grows — only the lines added since
 * the last look — so a long session costs no more to follow than a short one.
 */

import type { Line, TurnBy } from '@sccode/home/format';

import { goesByItself, type Goal } from './goal.ts';
import type { Session } from './session.ts';
import { itemsOf, todoIn } from './todo.ts';
import { transcript } from './transcript.ts';

/** A step as a face says it (`words.ts`): the tool, and its arguments cut short. */
export interface DoingStep {
  readonly tool: string;
  readonly args: Readonly<Record<string, string | number | boolean>>;
}

export interface DoingTodo {
  readonly done: number;
  readonly all: number;
  readonly now?: string;
}

export interface Doing {
  /** The turn under way; none between turns. */
  readonly turn?: { readonly n: number; readonly by: TurnBy; readonly since: string };
  readonly step?: DoingStep;
  /**
   * Files the hands changed in this turn, its members' at work included, at most `FILES`. Not from the snapshots: those
   * show the whole project, with what another session at work in it changed meanwhile.
   */
  readonly files?: readonly string[];
  readonly todo?: DoingTodo;
  readonly goal?: { readonly text: string; readonly state: Goal['state']; readonly budget: Goal['budget']; readonly used: { readonly turns: number; readonly minutes: number; readonly tokens: number }; readonly resumeAt?: string };
  readonly members?: { readonly working: number; readonly all: number };
  /** Background commands running now. */
  readonly jobs?: number;
  /** A turn cut off goes on by itself then: the person set it to (`cutoff.ts`). */
  readonly resumeAt?: string;
}

const CHARACTERS = 200;
const FILES = 200;

function shortened(args: unknown): DoingStep['args'] {
  const short: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries((args ?? {}) as Record<string, unknown>)) {
    if (typeof value === 'string') short[name] = value.length > CHARACTERS ? `${value.slice(0, CHARACTERS - 1)}…` : value;
    else if (typeof value === 'number' || typeof value === 'boolean') short[name] = value;
  }
  return short;
}

const listed = (items: NonNullable<ReturnType<typeof itemsOf>>): DoingTodo => {
  const done = items.filter((item) => item.state === 'done').length;
  const now = items.find((item) => item.state === 'doing') ?? items.find((item) => item.state === 'todo');
  return { done, all: items.length, ...(now === undefined ? {} : { now: now.text }) };
};

/** Follows one record: call it with the record's lines, whenever; it reads those it has not seen. */
export function follow(): (lines: readonly Line[]) => Pick<Doing, 'turn' | 'step' | 'files' | 'todo'> {
  let taken = 0;
  let turn: Doing['turn'];
  let step: DoingStep | undefined;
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
        files = [];
        // All done is gone with the turn that finished it (`todo.ts`).
        if (todo !== undefined && todo.done === todo.all) todo = undefined;
      } else if (line.kind === 'turn-end') {
        turn = undefined;
        step = undefined;
      } else if (line.kind === 'call' && line.parent === undefined) {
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
        // Another branch: the list that stands there.
        const there = todoIn(transcript(lines.slice(0, taken + 1)));
        todo = there === undefined ? undefined : listed([...there.items]);
      }
    }
    return { ...(turn === undefined ? {} : { turn }), ...(turn === undefined || step === undefined ? {} : { step }), ...(turn === undefined || files.length === 0 ? {} : { files }), ...(todo === undefined ? {} : { todo }) };
  };
}

/**
 * Whether something of an open session goes on without the person: its turn, a member's, a goal between its turns or
 * waiting for the model service, a turn set to go on at its time, a command whose end begins a turn. Not what waits for them (`asked`: who of it has a
 * question before them, itself as undefined), nor a command left running that may never end, such as a server: one that
 * went to the background by its time is taken for that, though its end begins a turn too.
 */
export function goesOn(session: Session, asked: ReadonlySet<string | undefined>): boolean {
  const goal = session.goal();
  if (session.running ? !asked.has(undefined) : goesByItself(goal) || session.goesOnAt() !== undefined) return true;
  return session.members().some((member) => member.working && !asked.has(member.name)) || session.jobList().some((job) => job.wake && job.moved === undefined && job.ended === undefined);
}

/** What an open session is doing; undefined when nothing is under way in it. */
export function doingOf(session: Session, followed: ReturnType<typeof follow>): Doing | undefined {
  const { turn, step, files = [], todo } = followed(session.lines());
  const goal = session.goal();
  const waits = goesByItself(goal);
  const jobs = session.jobs();
  const resumeAt = session.goesOnAt();
  const members = session.members();
  const working = members.filter((member) => member.working).length;
  if (!session.running && jobs === 0 && !waits && working === 0 && resumeAt === undefined) return undefined;
  const used = session.goalUse();
  const changed = [...new Set([...files, ...members.flatMap((member) => (member.working ? member.edited : []))])].slice(0, FILES);
  return {
    ...(turn === undefined ? {} : { turn }),
    ...(step === undefined ? {} : { step }),
    ...(changed.length === 0 ? {} : { files: changed }),
    ...(todo === undefined ? {} : { todo }),
    ...(goal === undefined || used === undefined || !waits ? {} : { goal: { text: goal.text, state: goal.state, budget: goal.budget, used, ...(goal.resumeAt === undefined ? {} : { resumeAt: goal.resumeAt }) } }),
    ...(members.length === 0 ? {} : { members: { working, all: members.length } }),
    ...(jobs === 0 ? {} : { jobs }),
    ...(resumeAt === undefined ? {} : { resumeAt }),
  };
}
