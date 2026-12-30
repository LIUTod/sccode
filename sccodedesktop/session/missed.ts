/**
 * Where that part of what a session read went that did not come from its services' caches, line by line from its record
 * like the meters (`meters.ts`): what was new, as everything is once, and what had been read before and was read anew,
 * by what came between as far as the record knows. In all it is what the share there (`Meters.hit`) says is missing.
 */

import type { Line } from '@sccode/home/format';

import { read } from './meters.ts';

type ModelLine = Extract<Line, { kind: 'model' }>;

/**
 * `new`: read for the first time. Of what was read anew, `step`: less than the blocks a service reads its cache in;
 * `model`: another model was asked, and each keeps its own; `packed`: the conversation was handed off and begins with
 * its note, or was told in short for that; `begun`: what stands before the conversation was another (how the agent
 * works, its tools); `level`: it was to think harder, or less; `pause`: longer after the question before than services
 * keep what they read at the least; `other`: nothing of these.
 */
export type Why = 'new' | 'step' | 'model' | 'packed' | 'begun' | 'level' | 'pause' | 'other';

export interface Missed {
  /** So many tokens, in so many questions. */
  readonly parts: Readonly<Record<Why, { readonly tokens: number; readonly times: number }>>;
}
interface Missing extends Missed {
  readonly parts: Record<Why, { tokens: number; times: number }>;
  /** By turn, the last question of the conversation as it stood then. */
  readonly turns: Map<number, ModelLine | undefined>;
  turn: number;
  /** When the last question of all was answered. */
  last: number;
  /** Since the last question. */
  packed: boolean;
  begun: boolean;
}

/** The largest there are; many services have smaller ones. */
const BLOCK = 2048;
const KEPT_MS = 5 * 60_000;

const nothing = (): { tokens: number; times: number } => ({ tokens: 0, times: 0 });
export const noneMissed = (): Missing => ({
  parts: { new: nothing(), step: nothing(), model: nothing(), packed: nothing(), begun: nothing(), level: nothing(), pause: nothing(), other: nothing() },
  turns: new Map(),
  turn: 0,
  last: Infinity,
  packed: false,
  begun: false,
});

/** Two that are both known, and not the same. */
const differ = (one: string | undefined, other: string | undefined): boolean => one !== undefined && other !== undefined && one !== other;
const answeredBy = ({ standIn, asked }: ModelLine): string | undefined => standIn?.by ?? asked;

/** Takes the next line of the record. */
export function missing(seen: Missing, line: Line): void {
  if (line.kind === 'turn-start') seen.turns.set((seen.turn = line.n), seen.turns.get(line.after));
  if (line.kind === 'undo') seen.turn = line.to;
  if (line.kind === 'forgot') seen.packed = true;
  if (line.kind === 'shown' && [line.system, line.here, line.tools, line.toolsAdded, line.toolsRemoved].some((its) => its !== undefined)) seen.begun = true;
  if (line.kind !== 'model' || line.estimated === true || read(line) === 0) return;
  const before = seen.turns.get(seen.turn);
  const all = read(line);
  const had = before === undefined ? 0 : read(before);
  const missed = all - (line.cacheRead ?? 0);
  // What it has more than the question before it can only be new, and the rest was read before.
  const again = Math.max(0, missed - Math.max(0, all - had));
  const add = (why: Why, tokens: number): void => {
    if (tokens === 0) return;
    seen.parts[why].tokens += tokens;
    seen.parts[why].times += 1;
  };
  add('new', missed - again);
  if (before !== undefined) add(whyOf(seen, before, line, again, all < had), again);
  seen.last = Date.parse(line.at);
  [seen.packed, seen.begun] = [false, false];
  // What a handoff was asked for with is not in what is asked next.
  if (line.handoff !== true) seen.turns.set(seen.turn, line);
}

function whyOf(seen: Missing, before: ModelLine, line: ModelLine, again: number, shorter: boolean): Why {
  if (differ(answeredBy(before), answeredBy(line))) return 'model';
  if (seen.packed || (line.handoff === true && shorter)) return 'packed';
  if (again < BLOCK) return 'step';
  if (seen.begun) return 'begun';
  if (differ(before.thinking, line.thinking)) return 'level';
  return Date.parse(line.at) - (line.ms ?? 0) - seen.last > KEPT_MS ? 'pause' : 'other';
}
