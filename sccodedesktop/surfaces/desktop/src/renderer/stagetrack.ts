/**
 * A session's line on the workbench as cells over time: the squares of a turn's line in its conversation (`course.ts`),
 * each as long as what it stands for took. What lies between two steps is the model at work, and is fainter; what
 * looked is fainter than what ran or changed something; a wait for the person that is over leaves its room empty.
 * All times in ms, as the host tells them (`session/track.ts`). Pure.
 */

import type { TrackStep, TrackTurn } from '@sccode/session/track';
import { verbOf } from '@sccode/session/words';

import { LOOKS } from './course.ts';

/** The later ones stand out more. `waits`: it waits for the person now. */
export type Ink = 'thought' | 'saw' | 'ran' | 'waits';
export interface Cell {
  readonly ink: Ink;
  readonly from: number;
  /** Absent: it goes on. */
  readonly to?: number;
  readonly steps: readonly TrackStep[];
}

export const MINUTE = 60_000;
/** What the lines show, from left to right. */
export interface Span {
  readonly from: number;
  readonly long: number;
}
/** While something goes on they end now, and are so long: the least that holds all of what goes on. */
const LONGS = [1, 2, 5, 10, 15, 20, 30].map((n) => n * MINUTE);
/** At rest they hold what was done last, this much of it at most. */
const REST = 180 * MINUTE;
/** `since`: when the eldest turn that goes on began; none goes on: what the lines hold altogether. */
export function spanOf(now: number, since: number | undefined, turns: readonly TrackTurn[]): Span | undefined {
  if (since !== undefined) {
    const long = LONGS.find((one) => now - since < one) ?? LONGS.at(-1)!;
    return { from: now - long, long };
  }
  const ends = turns.flatMap((turn) => turn.to ?? []);
  if (ends.length === 0) return undefined;
  const to = Math.max(...ends);
  const from = Math.max(to - REST, Math.min(...turns.map((turn) => turn.from)));
  const long = Math.max(LONGS[0]!, (to - from) * 1.06);
  return { from: to - long * (1 - 0.03), long };
}

/** For how long the lines stand as drawn now: a minute, or until the first of what goes on (`since`) would leave them, where they can hold more. */
export function drawnFor(now: number, since: number, { long }: Span): number {
  const full = since + long - now;
  return full > 0 ? Math.min(MINUTE, full) : MINUTE;
}

/** Marks of the hours over the lines: whole minutes, so far apart that they are read, and as far beyond the end as the lines move before they are drawn anew. */
const APART = 84;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120].map((n) => n * MINUTE);
export function marksOf({ from, long }: Span, width: number): readonly number[] {
  if (width <= 0) return [];
  const step = STEPS.find((one) => (one / long) * width >= APART) ?? STEPS.at(-1)!;
  // By the person's clock: a quarter of an hour is one also where the hour is not that of the world's clock.
  const off = new Date(from).getTimezoneOffset() * MINUTE;
  const first = Math.ceil((from - off) / step) * step + off;
  return Array.from({ length: Math.max(0, Math.floor((from + long + 2 * MINUTE - first) / step) + 1) }, (_, n) => first + n * step);
}

const RANK: Readonly<Record<Ink, number>> = { thought: 0, saw: 1, ran: 2, waits: 3 };
const inkOf = ({ tool }: TrackStep): Ink => (LOOKS.has(verbOf(tool)) ? 'saw' : 'ran');

interface Part {
  readonly ink: Ink;
  readonly from: number;
  readonly to: number;
  readonly steps: readonly TrackStep[];
}
/** Nothing is decided of it: it waits for the person, or for a word of the lock's that comes at once. */
const undecided = ({ to, held }: TrackStep): boolean => to === undefined && held !== undefined && held.at(-1)![1] === undefined;
/** When something was done of a step, up to `end`: at one moment, where nothing was. */
function worksOf({ at, to = Infinity, held = [] }: TrackStep, end: number): (readonly [from: number, to: number])[] {
  const works: [number, number][] = [];
  let from = at;
  for (const [asked, answered = Infinity] of held) {
    if (asked > from) works.push([from, asked]);
    from = Math.max(from, answered);
  }
  const over = Math.min(to, end);
  if (over > from || (over === from && works.length === 0)) works.push([from, over]);
  return works;
}
/** A turn from end to end; of steps side by side the one that stands out most. `end`: where what has no end is cut off. */
function partsOf(turn: TrackTurn, since: number, end: number): Part[] {
  const [from, to] = [Math.max(turn.from, since), Math.min(turn.to ?? end, end)];
  const its = turn.steps.flatMap((step) => worksOf(step, to).map((one) => ({ step, from: one[0], to: Math.min(one[1], to) }))).filter((one) => one.to >= from);
  const waits = turn.steps.flatMap(({ held = [] }) => held.flatMap(([asked, answered]) => (answered === undefined ? [] : [{ from: asked, to: answered }])));
  const points = [...new Set([from, to, ...[...its, ...waits].flatMap((one) => [one.from, one.to])])].filter((at) => at >= from && at <= to).sort((a, b) => a - b);
  const parts: Part[] = [];
  let [next, on]: [number, typeof its] = [0, []];
  const begun = its.sort((a, b) => a.from - b.from);
  for (let n = 0; n + 1 < points.length; n += 1) {
    const [a, b] = [points[n]!, points[n + 1]!];
    while (next < begun.length && begun[next]!.from <= a) on.push(begun[next++]!);
    on = on.filter((one) => one.to > a);
    if (on.length === 0 && waits.some((one) => one.from <= a && one.to > a)) continue;
    const ink = on.reduce<Ink>((most, one) => (RANK[inkOf(one.step)] > RANK[most] ? inkOf(one.step) : most), 'thought');
    parts.push({ ink, from: a, to: b, steps: on.map((one) => one.step) });
  }
  // One that took no time at all is in what stands there.
  for (const one of begun)
    if (one.from === one.to) {
      const at = parts.findIndex((part) => part.from <= one.from && part.to >= one.from);
      if (at >= 0) parts[at] = { ...parts[at]!, steps: [...parts[at]!.steps, one.step] };
    }
  return parts;
}

/** The steps of all of these, each once, in the order they came. */
function stepsOf(parts: readonly Part[]): readonly TrackStep[] {
  const its = new Map<string, TrackStep>();
  for (const { steps } of parts) for (const step of steps) if (!its.has(step.id)) its.set(step.id, step);
  return [...its.values()];
}
/** Those of one ink that touch are one. */
function joined(parts: readonly Part[]): Part[] {
  const runs: Part[][] = [];
  for (const part of parts) {
    const last = runs.at(-1)?.at(-1);
    if (last !== undefined && last.ink === part.ink && last.to === part.from) runs.at(-1)!.push(part);
    else runs.push([part]);
  }
  return runs.map((its) => (its.length === 1 ? its[0]! : { ink: its[0]!.ink, from: its[0]!.from, to: its.at(-1)!.to, steps: stepsOf(its) }));
}
/** Too short to be seen by themselves they are drawn together, in the ink of what took longest of them. */
function gathered(parts: readonly Part[], least: number): Part[] {
  const made: Part[] = [];
  let heap: Part[] = [];
  const close = (): void => {
    if (heap.length === 0) return;
    const took = new Map<Ink, number>();
    for (const { ink, from, to } of heap) took.set(ink, (took.get(ink) ?? 0) + to - from);
    const [ink] = [...took].reduce((most, one) => (one[1] > most[1] ? one : most));
    made.push({ ink, from: heap[0]!.from, to: heap.at(-1)!.to, steps: stepsOf(heap) });
    heap = [];
  };
  for (const part of parts) {
    if (heap.length > 0 && heap.at(-1)!.to !== part.from) close();
    if (heap.length === 0 && part.to - part.from >= least) {
      made.push(part);
      continue;
    }
    heap.push(part);
    if (part.to - heap[0]!.from >= least) close();
  }
  close();
  return made;
}

export interface Waiting {
  readonly since: number;
  /** The step that waits, by its name; none that is known: a member's, say. */
  readonly step?: string;
}
/**
 * Since when it waits for the person: `since`, while they are asked. Their answer is known here at once, and what came of
 * it a moment after: until then it stands as it did (`had`).
 */
export function waitingOf(turns: readonly TrackTurn[], since: number | undefined, had: Waiting | undefined): Waiting | undefined {
  const step = turns.at(-1)?.steps.find(undecided)?.id;
  if (since !== undefined) return { since, ...(step === undefined ? {} : { step }) };
  return had?.step !== undefined && had.step === step ? had : undefined;
}

export interface Given {
  /** From when on they are drawn. */
  readonly since: number;
  /** The least a cell stands for. */
  readonly least: number;
  readonly now: number;
  /** Nothing goes on: when it was over. A record cut off says no end of its own. */
  readonly over?: number | undefined;
  /** It waits for the person since then. */
  readonly waits?: number | undefined;
}
export function cellsOf(turns: readonly TrackTurn[], { since, least, now, over, waits }: Given): readonly Cell[] {
  const cells: Cell[] = [];
  for (const turn of turns) {
    const goes = turn.to === undefined && over === undefined;
    const end = goes ? now : Math.max(turn.from, over ?? now);
    if ((turn.to ?? end) < since) continue;
    const parts = joined(partsOf(turn, since, goes && waits !== undefined ? Math.max(turn.from, waits) : end));
    if (!goes) {
      cells.push(...joined(gathered(parts, least)));
      continue;
    }
    if (waits !== undefined) {
      cells.push(...joined(gathered(parts, least)), { ink: 'waits', from: Math.max(waits, since), steps: turn.steps.filter(undecided).slice(0, 1) });
      continue;
    }
    // What goes on is a cell of its own, from its first moment.
    const running = turn.steps.filter((step) => step.to === undefined && !undecided(step));
    const last = parts.at(-1);
    const lies = last !== undefined && last.steps.length === running.length && running.every((step) => last.steps.includes(step)) ? last : undefined;
    const before = lies === undefined ? parts : parts.slice(0, -1);
    const from = Math.max(since, lies?.from ?? Math.max(last?.to ?? turn.from, ...turn.steps.flatMap(({ held = [] }) => held.map(([, answered = 0]) => answered))));
    cells.push(...joined(gathered(before, least)), { ink: running.reduce<Ink>((most, step) => (RANK[inkOf(step)] > RANK[most] ? inkOf(step) : most), 'thought'), from, steps: running });
  }
  return cells;
}

/**
 * What a cell is about: its step, the longest of those that gave it its ink, and how long that was at work in it; of several,
 * how long the cell is. The model at work is no step, whatever was done in between; `waits`: the step that waits.
 */
export function aboutOf({ ink, from, to, steps }: Cell, now: number): { readonly step?: TrackStep | undefined; readonly ms: number } {
  const end = to ?? now;
  if (ink === 'thought' || ink === 'waits') return { step: ink === 'waits' ? steps[0] : undefined, ms: end - from };
  const took = (step: TrackStep): number => worksOf(step, end).reduce((sum, [begun, over]) => sum + Math.max(0, over - Math.max(begun, from)), 0);
  const [longest] = steps.filter((step) => inkOf(step) === ink).sort((a, b) => took(b) - took(a));
  return { step: longest, ms: steps.length === 1 ? took(steps[0]!) : end - from };
}

/** When a step failed, those told apart that are `least` apart. */
export function failsOf(turns: readonly TrackTurn[], since: number, least: number): readonly number[] {
  const at = turns.flatMap((turn) => turn.steps.flatMap((step) => (step.failed === true && step.to !== undefined && step.to >= since ? [step.to] : []))).sort((a, b) => a - b);
  return at.reduce<number[]>((told, one) => (told.length > 0 && one - told.at(-1)! < least ? told : [...told, one]), []);
}
