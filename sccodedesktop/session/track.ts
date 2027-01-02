/**
 * When a session did what, for its line on the workbench: its turns from when to when, and in each the steps of the
 * agent with their begin and end. All times are the record's own: a step ends with its result, and began as long before
 * that as the result says it took, for the calls of one answer are written down together and run one after another: one
 * is a step once its turn has come. While it is not decided whether it may, by the person or the lock, nothing is done of
 * it (`held`). A command that only calls one entry of the library is what that entry is, as in the conversation: it waits,
 * is refused and fails as that. What lies between two steps of a turn is the model at work. Only the turns the
 * conversation stands on are told. Read as the record grows; what is new since the last look is told alone (`fresh`), and
 * joined to what was told (`joinedTracks`). Pure: a page runs it too.
 */

import { mends, type Line, type ResultFact } from '@sccode/home/format';

import { backFrom } from './undo.ts';
import { meant, stepAsRun } from './words.ts';

export interface TrackStep {
  /** The call's name in the record. */
  readonly id: string;
  readonly tool: string;
  /** What it was about, in a few characters (`words.ts`). */
  readonly what?: string;
  /** In ms, as all times here. */
  readonly at: number;
  /** Absent while it is under way. */
  readonly to?: number;
  readonly failed?: true;
  /** When nothing was done of it, for the person had not answered; in order. The last of them without an end: it is not decided now. */
  readonly held?: readonly Held[];
}
export type Held = readonly [from: number, to?: number];
export interface TrackTurn {
  readonly n: number;
  readonly from: number;
  /** Absent while it runs. */
  readonly to?: number;
  readonly steps: readonly TrackStep[];
  /** Undone: the conversation no longer stands on it, and its steps are not told. */
  readonly gone?: true;
}

/** These write down that they may before they do anything, and a question is over with its answer: until then nothing is done. */
const DECIDED: ReadonlySet<string> = new Set(['shell', 'python', 'read', 'write', 'edit', 'seed', 'ask']);
/** Next to each other in an answer these go on together (`kernel/turn.ts`); any other comes when all before it are over. */
export const TOGETHER: ReadonlySet<string> = new Set(['shell', 'read', 'ask', 'recall', 'member']);
const WHAT = 80;
const cut = (text: string): string => (text.length > WHAT ? `${text.slice(0, WHAT - 1)}…` : text);

/** A step as it is followed. */
interface Own {
  readonly id: string;
  readonly tool: string;
  readonly what?: string;
  /** The hand that was called. */
  readonly hand: string;
  /** It only calls one entry of the library. */
  readonly library: boolean;
  /** When it was written down. */
  readonly called: number;
  at: number;
  to?: number;
  failed?: true;
  /** When it waited for the person, till they answered. */
  readonly held: (readonly [number, number])[];
  /** What is not decided, since when: the call itself, or one made inside it. */
  readonly open: Map<string, number>;
  /** What was decided of it, and how it ended: of what a library command calls. Refused by the person or by a rule is no failure. */
  allow?: boolean;
  ended?: ResultFact;
}
const toldOf = ({ id, tool, what, at, to, failed, held, open }: Own): TrackStep => {
  const all: Held[] = [...held].sort((a, b) => a[0] - b[0]);
  if (open.size > 0) all.push([Math.min(...open.values())]);
  return { id, tool, ...(what === undefined ? {} : { what }), at, ...(to === undefined ? {} : { to }), ...(failed === undefined ? {} : { failed }), ...(all.length === 0 ? {} : { held: all }) };
};

export interface Tracking {
  /** Those of the record's lines it has not read. */
  readonly read: (lines: readonly Line[]) => void;
  /** The turns that went on at that time, or since. */
  readonly since: (time: number) => readonly TrackTurn[];
  /** What has begun or ended since this was last asked. */
  readonly fresh: () => readonly TrackTurn[];
}

export function tracking(project: string): Tracking {
  let taken = 0;
  /** The time of the last line the session wrote itself: what was mended as the record was opened again is of that time, not of when it was opened. */
  let seen = 0;
  const turns: { readonly n: number; readonly from: number; to?: number; gone?: boolean; readonly steps: Map<string, Own> }[] = [];
  /** Which turn each goes on from. */
  const after = new Map<number, number>();
  /** By the turn's place, the steps of it that have changed. */
  const changed = new Map<number, Set<string>>();
  const told = ({ n, from, to, gone }: (typeof turns)[number], steps: Iterable<Own>): TrackTurn => ({ n, from, ...(to === undefined ? {} : { to }), ...(gone === true ? { steps: [], gone } : { steps: [...steps].map(toldOf) }) });
  const touch = (ids: Iterable<string> = [], place = turns.length - 1): void => {
    const its = changed.get(place) ?? new Set();
    changed.set(place, its);
    for (const id of ids) its.add(id);
  };
  /** The step a call made inside another belongs to, by that call's name. */
  const inside = new Map<string, Own>();
  /** The calls whose turn has not come, in their order; and the steps under way. */
  let due: Own[] = [];
  const going = new Set<Own>();
  const comes = (one: Own, at: number): void => {
    one.at = at;
    if (DECIDED.has(one.hand)) one.open.set(one.id, at);
    due = due.filter((other) => other !== one);
    going.add(one);
    turns.at(-1)!.steps.set(one.id, one);
    touch([one.id]);
  };
  const next = (at: number): void => {
    for (let [one] = due; one !== undefined && (going.size === 0 || (TOGETHER.has(one.hand) && [...going].every(({ hand }) => TOGETHER.has(hand)))); [one] = due) comes(one, at);
  };
  /** A step under way, by its own name or that of a call made inside it; what is said of one shows that its turn has come. */
  const under = (call: string, at: number): Own | undefined => {
    const late = due.find((one) => one.id === call);
    if (late !== undefined) comes(late, at);
    const one = inside.get(call) ?? turns.at(-1)?.steps.get(call);
    return one?.to === undefined ? one : undefined;
  };
  const over = (one: Own, at: number): void => {
    one.to = at;
    one.open.clear();
    going.delete(one);
    touch([one.id]);
  };
  const lets = (): void => {
    due = [];
    going.clear();
    inside.clear();
  };
  /** It is decided, or it ended without: `waited`: nothing was done until then. */
  const decided = (one: Own, call: string, at: number, waited: boolean): void => {
    const from = one.open.get(call);
    if (from === undefined) return;
    one.open.delete(call);
    if (waited && at > from) one.held.push([from, at]);
    touch([one.id]);
  };
  return {
    read(lines) {
      for (; taken < lines.length; taken += 1) {
        const line = lines[taken]!;
        if (!mends(line)) seen = Date.parse(line.at);
        const at = seen;
        if (line.kind === 'turn-start') {
          turns.push({ n: line.n, from: at, steps: new Map() });
          after.set(line.n, line.after);
          lets();
          touch();
        } else if (line.kind === 'undo') {
          const on = backFrom(after, line.to);
          for (const [place, turn] of turns.entries()) {
            if (on.has(turn.n) !== (turn.gone === true)) continue;
            turn.gone = !on.has(turn.n);
            touch(turn.steps.keys(), place);
          }
        } else if (line.kind === 'turn-end') {
          const turn = turns.at(-1);
          if (turn === undefined) continue;
          for (const one of [...going]) over(one, at);
          lets();
          turn.to = at;
          touch();
        } else if (line.kind === 'call' && line.parent !== undefined) {
          const one = under(line.parent, at);
          if (one === undefined) continue;
          inside.set(line.id, one);
          one.open.set(line.id, one.library ? one.at : at);
          touch([one.id]);
        } else if (line.kind === 'call') {
          if (turns.length === 0 || line.tool === 'todo') continue;
          const call = { id: line.id, tool: line.tool, args: line.args, nested: [] };
          const what = cut(stepAsRun(call, project, false).object);
          const [its] = meant(call);
          due.push({ id: line.id, tool: its!.tool, ...(what === '' ? {} : { what }), hand: line.tool, library: its !== call, called: at, at, held: [], open: new Map() });
          next(at);
        } else if (line.kind === 'gate') {
          const one = under(line.call, at);
          if (one === undefined) continue;
          if (one.id === line.call || one.library) one.allow = line.allow;
          decided(one, line.call, at, line.by === 'person' || !line.allow);
        } else if (line.kind === 'result') {
          const one = under(line.call, at);
          if (one === undefined) continue;
          if (one.id !== line.call) {
            decided(one, line.call, at, false);
            if (one.library) one.ended = line;
            continue;
          }
          // How long it was at work is not always known: from when its turn came, then; stopped before that, it was not at all.
          const ms = mends(line) ? undefined : (line.ms ?? (line.stopped === 'person' ? 0 : undefined));
          const begun = ms === undefined ? one.at : Math.min(at, Math.max(one.called, at - ms));
          // What it waited for first, it waited for from its begin.
          for (const [n, [from, to]] of one.held.entries()) if (from === one.at) one.held[n] = [begun, to];
          // Stopped, or answered, with nothing decided: it waited to the end.
          for (const [call, from] of one.open) if (from === one.at) one.open.set(call, begun);
          for (const call of [...one.open.keys()]) decided(one, call, at, line.stopped === 'person' || one.hand === 'ask');
          const end = one.ended ?? line;
          if (one.allow !== false && !end.ok && [end, line].every(({ stopped, lost }) => stopped === undefined && lost !== true)) one.failed = true;
          one.at = begun;
          over(one, at);
          next(at);
        }
      }
    },
    since: (time) => turns.filter(({ to, gone }) => gone !== true && (to === undefined || to >= time)).map((turn) => told(turn, turn.steps.values())),
    fresh() {
      const its = [...changed].map(([place, ids]) => told(turns[place]!, [...ids].map((id) => turns[place]!.steps.get(id)!)));
      changed.clear();
      return its;
    },
  };
}

/** What was told before with what is told now: a turn or a step that has ended stays so; one that is undone is no longer there. */
export function joinedTracks(had: readonly TrackTurn[], came: readonly TrackTurn[]): readonly TrackTurn[] {
  if (came.length === 0) return had;
  const turns = new Map(had.map((turn) => [turn.n, turn]));
  for (const turn of came) {
    if (turn.gone === true) {
      turns.delete(turn.n);
      continue;
    }
    const known = turns.get(turn.n);
    const steps = new Map(known?.steps.map((one) => [one.id, one]));
    for (const one of turn.steps) if (steps.get(one.id)?.to === undefined || one.to !== undefined) steps.set(one.id, one);
    const to = turn.to ?? known?.to;
    turns.set(turn.n, { n: turn.n, from: turn.from, ...(to === undefined ? {} : { to }), steps: [...steps.values()] });
  }
  return [...turns.values()].sort((a, b) => a.from - b.from);
}
