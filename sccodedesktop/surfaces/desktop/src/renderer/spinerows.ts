/**
 * The directory of a long session (`spine.tsx`), as facts: a row for each turn with the words it began with and what
 * came of it, the time where the person came back after a while, and which turn the view is at. Pure.
 */

import { unmarked } from '@sccode/session/titles';
import type { TurnView } from '@sccode/session/transcript';
import { turnLine } from '@sccode/session/words';

import { clock } from './clock.ts';
import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { stepsTold } from './stretches.ts';
import { askedOf } from './turnwords.ts';

/** What came of a turn, as full as its square is: words alone, steps, files changed; or it failed. */
export type Came = 'said' | 'ran' | 'did' | 'bad';

export type SpineRow =
  | { readonly kind: 'turn'; readonly key: string; readonly n: number; readonly said: string; readonly came: Came; readonly turn: TurnView }
  | { readonly kind: 'when'; readonly key: string; readonly at: string };

/** Away for this long, the time at which the person came back is said. */
const AWAY_MS = 3_600_000;

/** A turn's row stays the same object while the turn does (`steady.ts`), and is written again in another language only. */
const kept = new WeakMap<TurnView, { readonly language: string; readonly row: SpineRow }>();

function rowOf(turn: TurnView): SpineRow {
  const { language } = getPrefs();
  const had = kept.get(turn);
  if (had?.language === language) return had.row;
  // As a name is shown: without the marks of code around a word.
  const asked = unmarked(askedOf(turn));
  const row: SpineRow = { kind: 'turn', key: String(turn.n), n: turn.n, said: asked === '' ? t('第 {n} 轮', { n: turn.n }) : asked, came: turn.state === 'failed' ? 'bad' : turn.changed.length > 0 ? 'did' : turn.steps > 0 ? 'ran' : 'said', turn };
  kept.set(turn, { language, row });
  return row;
}

export function spineRows(turns: readonly TurnView[]): SpineRow[] {
  return turns.flatMap((turn, at): SpineRow[] => {
    const before = turns[at - 1];
    const back = before === undefined || Date.parse(turn.started) - Date.parse(before.ended ?? before.started) >= AWAY_MS;
    return [...(back ? [{ kind: 'when', key: `${String(turn.n)} at`, at: turn.started } as const] : []), rowOf(turn)];
  });
}

/** The same rows, by what is drawn of them: the steps of the turn under way change none of it until they change its square. */
export const sameRows = (was: readonly SpineRow[], now: readonly SpineRow[]): boolean =>
  was.length === now.length &&
  was.every((one, at) => {
    const other = now[at]!;
    if (one.kind === 'when' || other.kind === 'when') return one.kind === other.kind && one.key === other.key;
    return one.turn === other.turn || (one.n === other.n && one.turn.state === 'running' && other.turn.state === 'running' && one.said === other.said && one.came === other.came);
  });

/** What a turn came to, in one line: when it began, how it ended, how long it took, its steps and the files it changed. */
export const factsOf = (turn: TurnView): string => [clock(turn.started), turnLine({ ...turn, steps: stepsTold(turn) }, getPrefs().language), ...(turn.changed.length === 0 ? [] : [t('修改了 {n} 个文件', { n: turn.changed.length })])].join(' · ');

/**
 * How far down the conversation what is read stands, for a view at `top`: just under its upper edge. Within a view of
 * the end it goes down to the lower one, so that the last turns, which cannot come up to the edge, are passed too.
 */
export function lineAt({ top, view, tall }: { readonly top: number; readonly view: number; readonly tall: number }): number {
  const left = Math.max(0, tall - view - top);
  return top + 30 + (left >= view || view === 0 ? 0 : (1 - left / view) * view);
}

/** A turn gone to: how far down the view it came to rest, and until when the view may still settle there. */
export interface Rests {
  readonly at: number;
  readonly settles: number;
}
/** It is the one being read until it is moved from its place by more than this: near the end it cannot come up to the edge. */
const MOVED = 24;
/** The view settles there: until then a move that leaves it in view is not the person's. */
const SETTLES_MS = 500;
/**
 * Whether a turn gone to is still the one being read, now that it is `at` so far down the view: undefined when it was
 * left. The time to settle begins as it is there, not as it was asked for. Where it stands was a guess until the rows
 * drawn for it were `measured`: what that changes is never the person's move, however long it took the computer.
 */
export function restsAt(was: Rests | undefined, { at, view, now, measured }: { readonly at: number; readonly view: number; readonly now: number; readonly measured: boolean }): Rests | undefined {
  const inView = at > -MOVED && at < view;
  if (was === undefined) return inView ? { at, settles: now + SETTLES_MS } : undefined;
  if (inView && (measured || now < was.settles)) return { at, settles: was.settles };
  return Math.abs(was.at - at) <= MOVED ? was : undefined;
}

/** A row of the conversation at which a turn begins. */
export interface Begin {
  readonly row: number;
  readonly turn: number;
}
export const beginsIn = (entries: readonly { readonly key: string; readonly turn?: number | undefined }[]): readonly Begin[] => entries.flatMap(({ turn }, row) => (turn === undefined ? [] : [{ row, turn }]));
export const sameBegins = (was: readonly Begin[], now: readonly Begin[]): boolean => was.length === now.length && was.every((one, at) => one.row === now[at]!.row && one.turn === now[at]!.turn);

/** The turns the conversation has rows of: one in which the program only noted something for the model is not shown there, and there is nowhere to go. */
export function turnsShown(turns: readonly TurnView[], begins: readonly Begin[]): readonly TurnView[] {
  const shown = new Set(begins.map(({ turn }) => turn));
  return turns.filter(({ n }) => shown.has(n));
}

/** The turn a row belongs to: the last that began at it or before; of what stands above the first, the first. */
export function turnAt(begins: readonly Begin[], row: number): number | undefined {
  let low = 0;
  let high = begins.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (begins[middle]!.row <= row) low = middle + 1;
    else high = middle;
  }
  return begins[Math.max(0, low - 1)]?.turn;
}
