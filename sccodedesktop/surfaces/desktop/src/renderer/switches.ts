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

/** A model by the one name it goes by everywhere, its own in the settings: from the label `name (id) thinking=level`. */
export const modelName = (label: unknown): string => (typeof label === 'string' ? label.replace(/ \(.*$| thinking=\S*$/, '') : '');
/** The service's name for it, which the same label gives beside. */
const idIn = (label: string): string | undefined => / \((.+)\)/.exec(label)?.[1];

/** Which two, when they are not one: by their names; by the service's, where another was set up under the name of the first. */
function between(from: string, to: string): Pick<Switch, 'from' | 'to'> | undefined {
  const [was, now] = [modelName(from), modelName(to)];
  if (was !== now) return { from: was, to: now };
  const [had, has] = [idIn(from), idIn(to)];
  return had === undefined || has === undefined || had === has ? undefined : { from: had, to: has };
}

/**
 * The model a turn that ended at `ended` was asked of: the one set last before that; where none was (the settings'
 * own), the one its words name; else the session's `now`, while it was never changed.
 */
export function modelAsked(lines: readonly Line[], ended: string | undefined, now: string | undefined): string {
  const before = (line: Line): boolean => ended === undefined || line.at <= ended;
  const label = lines.findLast((line) => before(line) && modelIn(line) !== undefined);
  if (label !== undefined) return modelName(modelIn(label));
  // Changed since, and nothing before says from which: not known.
  return lines.some((line) => line.kind === 'set' && line.what === 'model') ? '' : modelName(now);
}

/** The model a line names: one set, the session's own a question was asked of first, or the one that said its words. */
const modelIn = (line: Line): unknown => (line.kind === 'set' && line.what === 'model' ? line.to : line.kind === 'model' ? (line.standIn?.of ?? line.asked) : line.kind === 'said' && line.who === 'agent' ? line.model : undefined);

interface Seen {
  readonly found: Map<number, readonly Switch[]>;
  turn: number;
  /** The model set, by its label. */
  now: string | undefined;
  /** The last change, while nothing has been asked of the model since, and the label it was changed from. */
  open: { readonly said: Switch; readonly line: number; readonly from: string } | undefined;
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
  const two = turn === 0 || from === undefined || now === '' ? undefined : between(from, now);
  return two === undefined ? undefined : { line: (lines.at(-1)?.line ?? 0) + 1, ...two, turn };
}
const seenIn = scanned<Seen>(
  () => ({ found: new Map(), turn: 0, now: undefined, open: undefined, stoodIn: false }),
  (seen, line) => {
    if (line.kind === 'turn-start') seen.turn = line.n;
    // Changed after an undo, it stands after the turn that was gone back to: those left out are not shown.
    if (line.kind === 'undo') seen.turn = line.to;
    if (line.kind === 'model') seen.stoodIn = line.standIn !== undefined;
    if (line.kind === 'turn-start' || line.kind === 'model') seen.open = undefined;
    // Begun with the settings' own model, which no `set` names: its first words do.
    if (line.kind === 'said' && seen.now === undefined && !seen.stoodIn && typeof modelIn(line) === 'string') seen.now = modelIn(line) as string;
    if (line.kind !== 'set' || line.what !== 'model') return;
    const { found, turn, now, open } = seen;
    const to = typeof line.to === 'string' ? line.to : '';
    if (turn > 0 && now !== undefined && between(now, to) !== undefined) {
      const its = (found.get(turn) ?? []).filter((one) => one !== open?.said);
      const first = { line: open?.line ?? line.line, from: open?.from ?? now };
      const two = between(first.from, to);
      const said = two === undefined ? undefined : { line: first.line, ...two };
      seen.open = said === undefined ? undefined : { said, ...first };
      found.set(turn, said === undefined ? its : [...its, said]);
    }
    seen.now = to;
  },
);
