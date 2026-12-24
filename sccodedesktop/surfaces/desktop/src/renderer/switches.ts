/**
 * The session's model changed on the way: between which two, and where in the conversation it is said.
 * Models tried one after another before the next request are one change, and none when it ends where it began.
 */

import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

export interface Switch {
  /** Where in the record: it is said before what came after it. */
  readonly line: number;
  readonly from: string;
  readonly to: string;
}

/** The record's `alias (model) thinking=level` as the model's own name; the alias where it gives none. */
export function modelSaid(label: unknown): string {
  if (typeof label !== 'string') return '';
  return / \((.+)\)/.exec(label)?.[1] ?? label.replace(/ thinking=.*$/, '');
}

/**
 * The model a turn that ended at `ended` was asked of: the one set last before that; where none was (the settings'
 * own), the one its words name; else the session's `now`, while it was never changed.
 */
export function modelAsked(lines: readonly Line[], ended: string | undefined, now: string | undefined): string {
  const before = (line: Line): boolean => ended === undefined || line.at <= ended;
  const label = lines.findLast((line) => before(line) && modelIn(line) !== undefined);
  if (label !== undefined) return modelSaid(modelIn(label));
  // Changed since, and nothing before says from which: not known.
  return lines.some((line) => line.kind === 'set' && line.what === 'model') ? '' : modelSaid(now);
}

/** The model a line names: one set, the session's own a question was asked of first, or the one that said its words. */
const modelIn = (line: Line): unknown => (line.kind === 'set' && line.what === 'model' ? line.to : line.kind === 'model' ? (line.standIn?.of ?? line.asked) : line.kind === 'said' && line.who === 'agent' ? line.model : undefined);

interface Seen {
  readonly found: Map<number, readonly Switch[]>;
  turn: number;
  now: string | undefined;
  /** The last change, while nothing has been asked of the model since. */
  open: Switch | undefined;
  /** Another answers in its place, for this turn (`standin.ts`): not a change of the person's. */
  stoodIn: boolean;
}

/** By the turn during or after which it was: its changes, in order. Before the first turn a model is chosen, not changed. */
export const switchesIn = (lines: readonly Line[]): ReadonlyMap<number, readonly Switch[]> => seenIn(lines).found;
/**
 * The session's model `now` is another than the record's last: changed while the session was closed (the one it had was
 * taken away and one is left). The record says so with the next turn; until then it is said after the last line.
 */
export function switchAhead(lines: readonly Line[], now: string): (Switch & { readonly turn: number }) | undefined {
  const { turn, now: from } = seenIn(lines);
  const to = modelSaid(now);
  return turn === 0 || from === undefined || to === '' || to === from ? undefined : { line: (lines.at(-1)?.line ?? 0) + 1, from, to, turn };
}
const seenIn = scanned<Seen>(
  () => ({ found: new Map(), turn: 0, now: undefined, open: undefined, stoodIn: false }),
  (seen, line) => {
    if (line.kind === 'turn-start') seen.turn = line.n;
    if (line.kind === 'model') seen.stoodIn = line.standIn !== undefined;
    if (line.kind === 'turn-start' || line.kind === 'model') seen.open = undefined;
    // Begun with the settings' own model, which no `set` names: its first words do.
    if (line.kind === 'said' && seen.now === undefined && !seen.stoodIn && modelIn(line) !== undefined) seen.now = modelSaid(modelIn(line));
    if (line.kind !== 'set' || line.what !== 'model') return;
    const { found, turn, now, open } = seen;
    const to = modelSaid(line.to);
    if (turn > 0 && now !== undefined && to !== now) {
      const its = (found.get(turn) ?? []).filter((one) => one !== open);
      const next: Switch = { line: open?.line ?? line.line, from: open?.from ?? now, to };
      seen.open = next.from === to ? undefined : next;
      found.set(turn, seen.open === undefined ? its : [...its, seen.open]);
    }
    seen.now = to;
  },
);
