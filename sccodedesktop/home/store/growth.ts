/**
 * How this sccode grew: one line for each thing that began, was judged,
 * was taken back, was offered. Only appended; where it stands now is read from it, never written beside it. The file is
 * in the home and not in `skills/`, so no hand of the agent writes it: what grows does not keep its own score.
 */

import { appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from './home.ts';
import type { Every } from './schedules.ts';

/**
 * Turns counted: how many; how many things went badly in them (going back over three turns is one, and so is a stop with the correction said right after it: `ruler/outcomes`);
 * and how many of the turns
 * were undone, stopped, corrected (one can be more than one).
 */
export interface TurnCount {
  readonly turns: number;
  readonly bad: number;
  readonly undone: number;
  readonly stopped: number;
  readonly corrected: number;
}

/** A turn that counted against what was on trial. */
export interface Against {
  readonly session: string;
  readonly turn: number;
  /** `broke`: a script of the skill's did not work in it. */
  readonly why: readonly ('undone' | 'stopped' | 'corrected' | 'broke')[];
  /** It is one thing with this turn of the session: together they count once. */
  readonly same?: number;
  /** For `broke`: what the script printed about it. */
  readonly said?: string;
}

/** A line of the seed taken out, or put in; `notes`: which of the trial's notes it rests on, by their place. */
export interface SeedLine {
  readonly take?: string;
  readonly put?: string;
  readonly notes?: readonly number[];
}

export interface TrialLine {
  readonly kind: 'trial';
  readonly at: string;
  readonly id: string;
  /** Who wrote the new seed: the agent in a session (its `seed` hand), or the program's own request to the model. */
  readonly by: 'agent' | 'program';
  /** What began it: a correction said again, enough of them gathered, or the agent in a conversation. */
  readonly began: 'again' | 'gathered' | 'asked';
  readonly why: string;
  /** The new seed's hash. */
  readonly hash: string;
  /** The notes it was given, each line as the notes had it. */
  readonly given?: readonly string[];
  readonly lines?: readonly SeedLine[];
  /** The turn the agent changed it in. */
  readonly from?: { readonly session: string; readonly turn: number };
  readonly tokens?: number;
  /** The history's change. */
  readonly change?: string;
}

/** The turn after which something was found changed, where nothing shuts commands in: whose doing it was is not known. */
export interface FoundAfter {
  readonly session: string;
  readonly turn: number;
}

export interface VerdictLine {
  readonly kind: 'verdict';
  readonly at: string;
  readonly trial?: string;
  /** The new seed stays; the old one is back; the person changed the seed, which stands; it was `found` changed, and stands. */
  readonly to: 'kept' | 'back' | 'person' | 'changed';
  readonly by: 'ruler' | 'person' | 'unknown';
  readonly found?: FoundAfter;
  /** The hash of the seed as this leaves it. */
  readonly hash: string;
  /** How many turns it was to take on each side; twenty in lines without it. */
  readonly of?: number;
  readonly before?: TurnCount;
  readonly after?: TurnCount;
  readonly against?: readonly Against[];
  readonly change?: string;
}

/** A skill of the agent's that did harm: out of use, or back as it was before (`former`). */
export interface AsideLine {
  readonly kind: 'aside';
  readonly at: string;
  readonly id: string;
  readonly skill: string;
  readonly used: TurnCount;
  readonly others: TurnCount;
  readonly against?: readonly Against[];
  /** Its scripts did not work, turn after turn; or earlier tasks, done again with it, went worse. Without it, the turns that used it went clearly worse. */
  readonly why?: 'broke' | 'redone';
  /** The version that did harm, by the history's change that left it. */
  readonly version?: string;
  /** The version in use again instead of it, and the change that put it back. */
  readonly former?: string;
  readonly change?: string;
}

/**
 * Written by a session that learns once it had asked for a page: not in use until it is over, when the folder is as it
 * was before (`before`: the change that left it so; none, it was not there) and the person is asked (`found`).
 */
export interface HeldLine {
  readonly kind: 'held';
  readonly at: string;
  readonly session: string;
  readonly skill: string;
  readonly before?: string;
  readonly over?: true;
}
/** One held back now; `runs`: the sessions that held it since it was last in use, for one may not have been able to put it back. */
export type Held = Pick<HeldLine, 'session' | 'before'> & { readonly runs: readonly string[] };

export interface OfferLine {
  readonly kind: 'offer';
  readonly at: string;
  readonly id: string;
  readonly project: string;
  readonly task: string;
  readonly every: Every;
  readonly timeZone: string;
  readonly budget: number;
  /** The times the person asked for it. */
  readonly seen: readonly { readonly session: string; readonly turn: number; readonly at: string }[];
}

/** A session begun to learn in: by itself (`app`), or because the person asked for it then. `web`: it could look at pages. */
export interface LearningLine {
  readonly kind: 'learning';
  readonly at: string;
  readonly session: string;
  readonly web: boolean;
  readonly by: 'app' | 'person';
}

/** What came of learning once: written when that session has ended, however it did. One without it was cut off with the program. */
export interface LearntLine {
  readonly kind: 'learnt';
  readonly at: string;
  readonly session: string;
  readonly began: string;
  readonly by: LearningLine['by'];
  readonly web: boolean;
  /** Spent by it and its members: what the day's measure is counted from. */
  readonly tokens: number;
  readonly ended: 'finished' | 'stopped' | 'budget' | 'failed';
  /** What stopped it: the person, their work beginning, the mains gone, learning turned off or its day's measure made less than was spent, or the program ending. Only what the person stopped is not begun anew for the same account. */
  readonly stopped?: 'person' | 'way' | 'battery' | 'off' | 'lost';
  readonly made: readonly { readonly id?: string; readonly name: string }[];
  readonly dropped: number;
  readonly pages?: number;
}

/** A note, or a line of the standing instructions (`rule`), taken out: kept here as it stood, so that it can be put back there. */
export interface CutLine {
  readonly kind: 'cut';
  readonly at: string;
  readonly of: 'note' | 'rule';
  readonly by: 'person' | 'agent';
  readonly line: string;
  /** For a note: which notes it stood in, and of which project. */
  readonly about?: 'person' | 'self' | 'project';
  readonly project?: string;
  /** The line it stood before. */
  readonly before?: string;
  readonly why?: string;
}

/** A skill written by a learning session that had read pages, once that session ended: this version is in the history, the folder is as it was before, and the person is asked whether it is to be used. */
export interface FoundLine {
  readonly kind: 'found';
  readonly at: string;
  readonly id: string;
  readonly session: string;
  /** Its folder in the home's skills; its name and what it says it is for. */
  readonly skill: string;
  readonly name: string;
  readonly why: string;
  readonly version: string;
  /** Of what its scripts keep beside themselves, the files that were put back with the rest, from the home: they are of that version too. */
  readonly data?: readonly string[];
  /** What it holds, as one mark (`session/proof.ts`): how it did in a redo is asked by that. */
  readonly mark?: string;
  readonly project?: string;
  readonly pages: readonly { readonly title: string; readonly url: string }[];
}

export type GrowthLine =
  | TrialLine
  | VerdictLine
  | AsideLine
  | OfferLine
  | LearningLine
  | LearntLine
  | CutLine
  | HeldLine
  | FoundLine
  | { readonly kind: 'found-answer'; readonly at: string; readonly found: string; readonly yes: boolean }
  | { readonly kind: 'cut-back'; readonly at: string; readonly of: CutLine['of']; readonly line: string }
  /** Other words for a note or a line of the standing instructions: it is the same one (`session/tree.ts`, by the digests of its lines). */
  | { readonly kind: 'reworded'; readonly at: string; readonly of: CutLine['of']; readonly was: string; readonly now: string }
  /** The person wants this thing of the account looked at no more (`session/friction.ts`), unless it happens anew. */
  | { readonly kind: 'watch-dropped'; readonly at: string; readonly watch: string }
  /** The seed found other than the program left it: the person changed it (`changed`: when the file says); `app`: as it came; `unknown`: `found` so after a turn. */
  | { readonly kind: 'seed'; readonly at: string; readonly by: 'person' | 'app' | 'unknown'; readonly found?: FoundAfter; readonly hash: string; readonly changed: string; readonly change?: string }
  /** A draft that never went on trial, and why; `answered`: false when the model gave none. */
  | { readonly kind: 'refused'; readonly at: string; readonly why: string; readonly given: readonly string[]; readonly tokens: number; readonly answered?: false }
  /** The person paused drafting, or set it going (again). */
  | { readonly kind: 'paused' | 'going'; readonly at: string }
  | { readonly kind: 'answer'; readonly at: string; readonly offer: string; readonly yes: boolean; readonly schedule?: string }
  /** The person put it back; `changed`: it was written anew, and is in use as what it is now. */
  | { readonly kind: 'put-back'; readonly at: string; readonly skill: string; readonly changed?: true };

/** Trials taken back in a row before drafting stops by itself. */
export const BACK_IN_A_ROW = 2;

export interface Growth {
  /** Whether new seeds are drafted by themselves: going, paused by the person, or stopped after two taken back. */
  readonly drafting: 'going' | 'paused' | 'stopped';
  readonly since?: string;
  /** Trials taken back in a row. */
  readonly back: number;
  /** The seed's hash as the program last knew it; none before it first looked. */
  readonly seed?: string;
  /** When the seed last changed for good: a kept trial's beginning, or the person's own edit; '' when never. */
  readonly settled: string;
  /** By skill, what was set aside and still is, or is back as it was before (`former`). */
  readonly aside: ReadonlyMap<string, AsideLine>;
  /** Skills written after pages were asked for, and not dealt with yet: not in use. */
  readonly held: ReadonlyMap<string, Held>;
}

const KINDS: ReadonlySet<string> = new Set(['trial', 'verdict', 'aside', 'offer', 'seed', 'refused', 'paused', 'going', 'answer', 'put-back', 'learning', 'learnt', 'watch-dropped', 'cut', 'cut-back', 'reworded', 'held', 'found', 'found-answer']);

/** Where it stands, from its lines in order. */
export function growthOf(lines: readonly GrowthLine[]): Growth {
  let drafting: Growth['drafting'] = 'going';
  let since: string | undefined;
  let back = 0;
  let seed: string | undefined;
  let settled = '';
  const aside = new Map<string, AsideLine>();
  const held = new Map<string, Held>();
  const began = new Map<string, string>();
  for (const line of lines) {
    switch (line.kind) {
      case 'trial':
        seed = line.hash;
        began.set(line.id, line.at);
        break;
      case 'verdict':
        seed = line.hash;
        if (line.to === 'back') {
          back += 1;
          if (back >= BACK_IN_A_ROW && drafting === 'going') {
            drafting = 'stopped';
            since = line.at;
          }
        } else if (line.to !== 'changed') {
          back = 0;
          settled = line.to === 'kept' ? (began.get(line.trial ?? '') ?? line.at) : line.at;
        }
        break;
      case 'seed':
        seed = line.hash;
        // Only what is known to be the person's own settles what was said before it.
        if (line.by !== 'person') break;
        back = 0;
        settled = line.changed;
        break;
      case 'paused':
        drafting = 'paused';
        since = line.at;
        break;
      case 'going':
        drafting = 'going';
        since = undefined;
        back = 0;
        break;
      case 'aside':
        aside.set(line.skill, line);
        break;
      case 'put-back':
        aside.delete(line.skill);
        break;
      case 'held':
        if (line.over === true) held.delete(line.skill);
        else held.set(line.skill, { session: line.session, runs: [...(held.get(line.skill)?.runs ?? []), line.session], ...(line.before === undefined ? {} : { before: line.before }) });
        break;
      default:
        break;
    }
  }
  return { drafting, ...(since === undefined ? {} : { since }), back, ...(seed === undefined ? {} : { seed }), settled, aside, held };
}

export const growthFile = (home: Home): string => join(home.root, 'growth.jsonl');

/** Read once for each state of the file: it is looked at before every question to the model. */
const read = new Map<string, { readonly mark: string; readonly lines: readonly GrowthLine[]; readonly now: Growth }>();

function looked(home: Home): { readonly lines: readonly GrowthLine[]; readonly now: Growth } {
  const file = growthFile(home);
  if (!existsSync(file)) return { lines: [], now: growthOf([]) };
  const { size, mtimeMs } = statSync(file);
  const mark = `${String(size)} ${String(mtimeMs)}`;
  const known = read.get(file);
  if (known?.mark === mark) return known;
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((row): GrowthLine[] => {
      try {
        const line = JSON.parse(row) as GrowthLine;
        return KINDS.has(line.kind) && typeof line.at === 'string' ? [line] : [];
      } catch {
        return [];
      }
    });
  const found = { mark, lines, now: growthOf(lines) };
  read.set(file, found);
  return found;
}

export const readGrowth = (home: Home): readonly GrowthLine[] => looked(home).lines;
export const growthNow = (home: Home): Growth => looked(home).now;

/** The file's last byte, to see whether a crash cut its last line off. */
export function endsWhole(file: string): boolean {
  if (!existsSync(file)) return true;
  const { size } = statSync(file);
  if (size === 0) return true;
  const fd = openSync(file, 'r');
  try {
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    return last[0] === 0x0a;
  } finally {
    closeSync(fd);
  }
}

export function keepGrowth(home: Home, line: GrowthLine): void {
  const file = growthFile(home);
  appendFileSync(file, `${endsWhole(file) ? '' : '\n'}${JSON.stringify(line)}\n`);
}
