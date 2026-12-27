/**
 * When a session did what, for its line on the workbench: its turns from when to when, and in each the steps of the
 * agent with their begin and end. All times are the record's own: a step begins with its call, or with the person's yes
 * where it waited for one, and ends with its result. What lies between two steps of a turn is the model at work. Read
 * as the record grows; what is new since the last look is told alone (`fresh`), and joined to what was told (`joinedTracks`).
 * Pure: a page runs it too.
 */

import { mends, type Line } from '@sccode/home/format';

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
}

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
  const turns: { readonly n: number; readonly from: number; to?: number; readonly steps: Map<string, TrackStep> }[] = [];
  /** By the turn's place, the steps of it that have changed. */
  const changed = new Map<number, Set<string>>();
  const told = ({ n, from, to }: (typeof turns)[number], steps: readonly TrackStep[]): TrackTurn => ({ n, from, ...(to === undefined ? {} : { to }), steps });
  const touch = (id?: string): void => {
    const its = changed.get(turns.length - 1) ?? new Set();
    if (id !== undefined) its.add(id);
    changed.set(turns.length - 1, its);
  };
  const set = (id: string, more: (had: TrackStep) => Partial<TrackStep>): void => {
    const steps = turns.at(-1)?.steps;
    const had = steps?.get(id);
    if (had === undefined) return;
    steps!.set(id, { ...had, ...more(had) });
    touch(id);
  };
  /** Refused by the person or by a rule: that is no failure. */
  const refused = new Set<string>();
  return {
    read(lines) {
      for (; taken < lines.length; taken += 1) {
        const line = lines[taken]!;
        if (!mends(line)) seen = Date.parse(line.at);
        const at = seen;
        if (line.kind === 'turn-start') {
          turns.push({ n: line.n, from: at, steps: new Map() });
          refused.clear();
          touch();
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
          touch(line.id);
        } else if (line.kind === 'gate') {
          if (!line.allow) refused.add(line.call);
          if (line.by === 'person') set(line.call, (had) => ({ at, asked: had.at }));
        } else if (line.kind === 'result') {
          const failed = !line.ok && line.stopped === undefined && line.lost !== true && !refused.has(line.call);
          set(line.call, () => ({ to: at, ...(failed ? { failed: true as const } : {}) }));
        }
      }
    },
    since: (time) => turns.filter(({ to }) => to === undefined || to >= time).map((turn) => told(turn, [...turn.steps.values()])),
    fresh() {
      const its = [...changed].map(([place, ids]) => told(turns[place]!, [...ids].map((id) => turns[place]!.steps.get(id)!)));
      changed.clear();
      return its;
    },
  };
}

/** What was told before with what is told now: a turn or a step that has ended stays so. */
export function joinedTracks(had: readonly TrackTurn[], came: readonly TrackTurn[]): readonly TrackTurn[] {
  if (came.length === 0) return had;
  const turns = new Map(had.map((turn) => [turn.n, turn]));
  for (const turn of came) {
    const known = turns.get(turn.n);
    const steps = new Map(known?.steps.map((one) => [one.id, one]));
    for (const one of turn.steps) if (steps.get(one.id)?.to === undefined || one.to !== undefined) steps.set(one.id, one);
    const to = turn.to ?? known?.to;
    turns.set(turn.n, { n: turn.n, from: turn.from, ...(to === undefined ? {} : { to }), steps: [...steps.values()] });
  }
  return [...turns.values()].sort((a, b) => a.from - b.from);
}
