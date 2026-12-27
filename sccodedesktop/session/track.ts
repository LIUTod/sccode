/**
 * When a session did what, for its line on the workbench: its turns from when to when, and in each the steps of the
 * agent with their begin and end. All times are the record's own: a step ends with its result, and began as long before
 * that as the result says it took, for the calls of one answer are written down together and run one after another; where
 * it waited for the person it began with their yes. What lies between two steps of a turn is the model at work. Only the
 * turns the conversation stands on are told. Read as the record grows; what is new since the last look is told alone
 * (`fresh`), and joined to what was told (`joinedTracks`).
 * Pure: a page runs it too.
 */

import { mends, type Line } from '@sccode/home/format';

import { backFrom } from './undo.ts';
import { meant, step } from './words.ts';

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
  /** It waited for the person from then until it began. */
  readonly asked?: number;
}
export interface TrackTurn {
  readonly n: number;
  readonly from: number;
  /** Absent while it runs. */
  readonly to?: number;
  readonly steps: readonly TrackStep[];
  /** Undone: the conversation no longer stands on it, and its steps are not told. */
  readonly gone?: true;
}

/** These write down that they may before they do anything: stopped without that, one was still waiting for the person. */
const DECIDED: ReadonlySet<string> = new Set(['shell', 'python', 'read', 'write', 'edit', 'seed']);
const WHAT = 80;
const cut = (text: string): string => (text.length > WHAT ? `${text.slice(0, WHAT - 1)}…` : text);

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
  const turns: { readonly n: number; readonly from: number; to?: number; gone?: boolean; readonly steps: Map<string, TrackStep> }[] = [];
  /** Which turn each goes on from. */
  const after = new Map<number, number>();
  /** By the turn's place, the steps of it that have changed. */
  const changed = new Map<number, Set<string>>();
  const told = ({ n, from, to, gone }: (typeof turns)[number], steps: readonly TrackStep[]): TrackTurn => ({ n, from, ...(to === undefined ? {} : { to }), ...(gone === true ? { steps: [], gone } : { steps }) });
  const touch = (ids: Iterable<string> = [], place = turns.length - 1): void => void changed.set(place, new Set([...(changed.get(place) ?? []), ...ids]));
  const set = (id: string, more: (had: TrackStep) => Partial<TrackStep>): void => {
    const steps = turns.at(-1)?.steps;
    const had = steps?.get(id);
    if (had === undefined) return;
    steps!.set(id, { ...had, ...more(had) });
    touch([id]);
  };
  /** The calls of the turn: which tool, when it was written down, and what was decided of it. Refused by the person or by a rule is no failure. */
  const calls = new Map<string, { readonly tool: string; readonly at: number; allow?: boolean }>();
  return {
    read(lines) {
      for (; taken < lines.length; taken += 1) {
        const line = lines[taken]!;
        if (!mends(line)) seen = Date.parse(line.at);
        const at = seen;
        if (line.kind === 'turn-start') {
          turns.push({ n: line.n, from: at, steps: new Map() });
          after.set(line.n, line.after);
          calls.clear();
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
          for (const { id, to } of turn.steps.values()) if (to === undefined) set(id, () => ({ to: at }));
          turn.to = at;
          touch();
        } else if (line.kind === 'call') {
          const turn = turns.at(-1);
          if (turn === undefined || line.parent !== undefined || line.tool === 'todo') continue;
          const call = { id: line.id, tool: line.tool, args: line.args, nested: [] };
          const what = cut(step(call, project, 'en').object);
          turn.steps.set(line.id, { id: line.id, tool: meant(call)[0]!.tool, ...(what === '' ? {} : { what }), at });
          calls.set(line.id, { tool: line.tool, at });
          touch([line.id]);
        } else if (line.kind === 'gate') {
          const call = calls.get(line.call);
          if (call === undefined) continue;
          call.allow = line.allow;
          if (line.by === 'person') set(line.call, (had) => ({ at, asked: had.at }));
          else if (DECIDED.has(call.tool)) set(line.call, () => ({ at }));
        } else if (line.kind === 'result') {
          const call = calls.get(line.call);
          if (call === undefined) continue;
          const failed = !line.ok && line.stopped === undefined && line.lost !== true && call.allow !== false;
          // How long it was at work is not always known; stopped before its turn came, it was not at all.
          const ms = mends(line) ? undefined : (line.ms ?? (line.stopped === 'person' ? 0 : undefined));
          const begun = ms === undefined ? undefined : Math.min(at, Math.max(call.at, at - ms));
          const waited = call.tool === 'ask' || (line.stopped === 'person' && call.allow === undefined && DECIDED.has(call.tool));
          set(line.call, (had) => ({
            to: at,
            ...(had.asked !== undefined ? { asked: begun ?? had.asked } : waited && begun !== at ? { asked: begun ?? had.at, at } : { at: begun ?? had.at }),
            ...(failed ? { failed: true as const } : {}),
          }));
        }
      }
    },
    since: (time) => turns.filter(({ to, gone }) => gone !== true && (to === undefined || to >= time)).map((turn) => told(turn, [...turn.steps.values()])),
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
