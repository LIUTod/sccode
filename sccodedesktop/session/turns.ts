/**
 * The person's turns, over every session of the home, as the records tell them: how each went (`ruler/outcomes`), when,
 * with which words, and which skills it used. What the seed, the skills and the habits are judged by.
 *
 * Reading every record each time would cost more with every week of use: what a record gave is kept in memory for as
 * long as the file has not grown. The first time, and after a long session's turn, it is still much: whoever may wait
 * has them read a little at a time first (`readTurns`). Corrections come from the notes, which change by themselves, so
 * they are put on after.
 */

import { statSync } from 'node:fs';
import { basename } from 'node:path';

import { belongsTo, type Line } from '@sccode/home/format';
import { listSessions, localZone, readRecord, readRecordInParts, sessionFolder, type Against, type Home, type TurnCount } from '@sccode/home/store';
import { correctedTurns, notesIn, type Note } from '@sccode/ruler/memory';
import { badly, badThings, outcomes, type Outcome } from '@sccode/ruler/outcomes';
import { skillTouches } from '@sccode/ruler/skills';

import { dayIn } from './digest.ts';
import { failedSteps, type FailedStep } from './failedsteps.ts';
import { skillRuns, type SkillRun } from './skillruns.ts';

export interface PersonTurn extends Outcome {
  readonly session: string;
  readonly project: string;
  /** When it began, and when it ended (its last fact, for one still running). */
  readonly at: string;
  readonly endedAt: string;
  /** The person's words it began with. */
  readonly words: string;
  /** The first turn of a session that carries nothing on: its words stand alone. */
  readonly opening: boolean;
  /** Nothing went with the words (a picture, a file). */
  readonly plain: boolean;
  /** The skills it used, by folder. */
  readonly used: readonly string[];
  /** It went badly: the turn that thing is called by, the same for every turn it took in (`ruler/outcomes`). */
  readonly thing?: number;
}

/** What one record gives: the person's turns in it, when the turns began that wrote each skill, how its scripts ran there, and the steps that failed. */
interface Told {
  readonly project: string;
  readonly turns: readonly PersonTurn[];
  readonly wrote: ReadonlyMap<string, readonly { readonly turn: number; readonly at: string }[]>;
  readonly ran: readonly SkillRun[];
  readonly failed: readonly FailedStep[];
  /** For a member's: the turn of the lead's it worked in. */
  readonly within?: { readonly session: string; readonly turn: number };
  /** The last turn there is, whoever began it, and the skills it used. */
  readonly lastTurn?: { readonly turn: number; readonly used: readonly string[] };
  /** The record's last moment. */
  readonly last: string;
}

function toldBy(lines: readonly Line[], id: string, marker: string): Told {
  const first = lines.find((line) => line.kind === 'session');
  const touches = skillTouches(lines, marker);
  const ran = skillRuns(lines, marker);
  const wrote = new Map<string, { turn: number; at: string }[]>();
  const at = new Map<number, { began: string; ended: string; words: string; plain: boolean }>();
  let turn: { began: string; ended: string; words: string; plain: boolean } | undefined;
  for (const line of lines) {
    if (line.kind === 'turn-start') {
      turn = { began: line.at, ended: line.at, words: '', plain: true };
      at.set(line.n, turn);
      for (const skill of touches.get(line.n)?.wrote ?? []) wrote.set(skill, [...(wrote.get(skill) ?? []), { turn: line.n, at: line.at }]);
    }
    if (turn === undefined) continue;
    if (line.kind === 'said' && line.who === 'person' && line.typedAt === undefined && turn.words === '') {
      turn.words = line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
      turn.plain = (line.parts ?? []).every((part) => part.type === 'text');
    }
    turn.ended = line.at;
    if (line.kind === 'turn-end') turn = undefined;
  }
  const head = first?.kind === 'session' ? first : undefined;
  const usedIn = (n: number): string[] => {
    const touch = touches.get(n);
    return [...new Set([...(touch?.used ?? []), ...ran.flatMap((run) => (run.turn === n && touch?.wrote.has(run.skill) !== true ? [run.skill] : []))])];
  };
  // A member's turns are work inside a turn of the lead's, not turns with the person.
  const turns =
    head === undefined || head.parent !== null
      ? []
      : outcomes(lines)
          .filter((one) => one.by === 'person')
          .map((one): PersonTurn => {
            const its = at.get(one.turn);
            return { ...one, session: id, project: belongsTo(head), at: its?.began ?? '', endedAt: its?.ended ?? '', words: its?.words ?? '', plain: its?.plain ?? false, opening: one.after === 0 && head.from === null, used: usedIn(one.turn) };
          });
  const within = head?.parent === undefined || head.parent === null ? undefined : { session: head.parent.session, turn: Number(/^c(\d+)\./.exec(head.parent.call)?.[1] ?? 0) };
  return { project: head === undefined ? '' : belongsTo(head), turns, wrote, ran, failed: failedSteps(lines), ...(at.size === 0 ? {} : { lastTurn: { turn: [...at.keys()].at(-1)!, used: usedIn([...at.keys()].at(-1)!) } }), ...(within === undefined ? {} : { within }), last: lines.at(-1)?.at ?? '' };
}

const kept = new Map<string, { readonly mark: string; readonly told: Told }>();
const NOTHING: Told = { project: '', turns: [], wrote: new Map(), ran: [], failed: [], last: '' };

/** A record as it stands: another mark, and it has grown. Undefined: there is none. */
function markOf(records: string): string | undefined {
  const stat = statSync(records, { throwIfNoEntry: false });
  return stat === undefined ? undefined : `${String(stat.size)} ${String(stat.mtimeMs)}`;
}
const markerOf = (home: Home): string => `${basename(home.root)}/skills/`;

/** What a session's record gives; `until`: as it stood then. One that cannot be read now gives what was read of it before. */
function told(home: Home, id: string, until?: string): Told {
  const folder = sessionFolder(home, id);
  const marker = markerOf(home);
  const mark = markOf(folder.records);
  if (mark === undefined) return NOTHING;
  const had = kept.get(folder.records);
  try {
    let known = had;
    if (known?.mark !== mark) {
      known = { mark, told: toldBy(readRecord(folder).lines, id, marker) };
      kept.set(folder.records, known);
    }
    if (until === undefined || known.told.last < until) return known.told;
    return toldBy(readRecord(folder).lines.filter((line) => line.at < until), id, marker);
  } catch {
    return had?.told ?? NOTHING;
  }
}

/** How long reading works before it lets other work through: less than a frame. */
const SLICE_MS = 10;
const reading = new Map<string, Promise<void>>();

/** Reads what the records gained since they were last read, a little at a time: what is asked for below is then there at once. */
export function readTurns(home: Home): Promise<void> {
  const under = reading.get(home.sessions);
  if (under !== undefined) return under;
  const now = (async () => {
    let since = performance.now();
    const rest = async (): Promise<void> => {
      if (performance.now() - since < SLICE_MS) return;
      await new Promise((done) => setImmediate(done));
      since = performance.now();
    };
    for (const id of listSessions(home)) {
      const folder = sessionFolder(home, id);
      try {
        const mark = markOf(folder.records);
        if (mark !== undefined && kept.get(folder.records)?.mark !== mark) kept.set(folder.records, { mark, told: toldBy((await readRecordInParts(folder, rest)).lines, id, markerOf(home)) });
      } catch {
        // Cannot be read now: `told` says what there is of it.
      }
      await rest();
    }
  })().finally(() => reading.delete(home.sessions));
  reading.set(home.sessions, now);
  return now;
}

/** The person's turns, in the order they began. `until`: as the records and the notes stood then. */
export function personTurns(home: Home, until?: string): PersonTurn[] {
  // Notes are dated by the day where the person is, moments are kept in UTC.
  const day = until === undefined ? undefined : dayIn(localZone(), new Date(until));
  const notes: readonly Note[] = notesIn(home.notes).filter((note) => day === undefined || note.date <= day);
  return listSessions(home)
    .flatMap((id) => {
      const { turns } = told(home, id, until);
      if (turns.length === 0) return [];
      const corrected = correctedTurns(notes, id);
      const all = corrected.size === 0 ? turns : turns.map((turn) => (corrected.has(turn.turn) ? { ...turn, corrected: true } : turn));
      const things = badThings(all);
      return things.size === 0 ? all : all.map((turn) => (things.has(turn.turn) ? { ...turn, thing: things.get(turn.turn)! } : turn));
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

export interface Wrote {
  readonly session: string;
  readonly turn: number;
  /** When the turn began. */
  readonly at: string;
}

/** The turns whose calls say they wrote each skill, by folder, in order: in any session, a member's or a schedule's too. */
export function skillsWritten(home: Home): Map<string, readonly Wrote[]> {
  const found = new Map<string, Wrote[]>();
  for (const session of listSessions(home)) for (const [skill, turns] of told(home, session).wrote) found.set(skill, [...(found.get(skill) ?? []), ...turns.map((one) => ({ session, ...one }))]);
  for (const turns of found.values()) turns.sort((a, b) => a.at.localeCompare(b.at));
  return found;
}

export interface Ran extends SkillRun {
  readonly session: string;
  /** The turn with the person it ran in: its own, or for a member's the lead's. */
  readonly under: { readonly session: string; readonly turn: number };
}

/** Every run of a skill's script, in any session, in order. */
export function skillsRan(home: Home): Ran[] {
  return listSessions(home)
    .flatMap((session) => {
      const { ran, within } = told(home, session);
      let lead = within;
      for (let up = lead; up !== undefined && up.session !== session; up = told(home, up.session).within) lead = up;
      return ran.map((run) => ({ ...run, session, under: lead ?? { session, turn: run.turn } }));
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

export interface Failed extends FailedStep {
  readonly session: string;
  readonly project: string;
}

/** Every step that failed since a moment, in order; not those of these sessions, nor of a member at work in one of them. */
export function stepsFailed(home: Home, since: string, except: ReadonlySet<string>): Failed[] {
  return listSessions(home)
    .flatMap((session) => {
      const { failed, project, within, last } = told(home, session);
      if (last < since || failed.length === 0) return [];
      for (let up: string | undefined = session, over = within; up !== undefined; up = over?.session, over = up === undefined ? undefined : told(home, up).within) if (except.has(up)) return [];
      return failed.flatMap((step) => (step.at < since ? [] : [{ ...step, session, project }]));
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** The last turn of a session, whoever began it, and the skills it used. */
export const lastTurnIn = (home: Home, session: string): { readonly turn: number; readonly used: readonly string[] } | undefined => told(home, session).lastTurn;
/** One of the person's turns, by its session and number. */
export const turnOf = (home: Home, session: string, turn: number): PersonTurn | undefined => told(home, session).turns.find((one) => one.turn === turn);

/**
 * The turns that say how the agent's way of working did: ended, and not by a failure (the model service or the
 * computer failed; that is no verdict on it), nor by sccode as it stopped or was closed.
 */
export const judged = (turn: PersonTurn): boolean => !['running', 'failed', 'lost'].includes(turn.ended) && (turn.ended !== 'stopped' || turn.stopped);

/**
 * The turns begun since a change, without a correction that is about one before it: said in the turn right after the
 * person stopped that one, or went back from it, it is one thing with it (`badThings`), and that one ran under what
 * was there before. What else went badly in such a turn stays. `all`: every turn, these among them.
 */
export function ofTheirOwn(turns: readonly PersonTurn[], all: readonly PersonTurn[], since: string): PersonTurn[] {
  const began = new Map(all.map((turn) => [`${turn.session}#${String(turn.turn)}`, turn.at]));
  return turns.map((turn) => {
    const { thing, ...rest } = turn;
    if (thing === undefined || began.get(`${turn.session}#${String(thing)}`)! >= since) return turn;
    // Taken away itself: that is the going back's, called by the last turn it took.
    const last = turn.undoneBy === undefined ? undefined : all.findLast((one) => one.session === turn.session && one.undoneBy === turn.undoneBy);
    return { ...rest, corrected: false, ...(last === undefined ? {} : { thing: last.turn }) };
  });
}

/** Turns counted: how many things went badly in them (`bad`), and how many of the turns were undone, stopped, corrected. */
export function countOf(turns: readonly PersonTurn[]): TurnCount {
  const having = (way: 'undone' | 'stopped' | 'corrected'): number => turns.filter((turn) => turn[way]).length;
  const things = new Set(turns.flatMap((turn) => (turn.thing === undefined ? [] : [`${turn.session}#${String(turn.thing)}`])));
  return { turns: turns.length, bad: things.size, undone: having('undone'), stopped: having('stopped'), corrected: having('corrected') };
}

/** How it went, in words for the history and the model. */
export const timesIn = (count: { readonly bad: number; readonly turns: number }): string => `${String(count.bad)} in ${String(count.turns)} turns`;

/** The turns that count against what they ran under, each with why, and which it is one thing with. */
export const against = (turns: readonly PersonTurn[]): Against[] =>
  turns.flatMap((turn) => (turn.thing === undefined ? [] : [{ session: turn.session, turn: turn.turn, why: badly(turn), ...(turn.thing === turn.turn ? {} : { same: turn.thing }) }]));

/** One of the turns a change is judged by; `why`: it went badly, and is one thing with the turn `same`. */
export type TurnMark = Pick<Against, 'session' | 'turn' | 'same'> & Partial<Pick<Against, 'why'>>;
export const marksOf = (turns: readonly PersonTurn[]): TurnMark[] => turns.map((turn) => against([turn])[0] ?? { session: turn.session, turn: turn.turn });
