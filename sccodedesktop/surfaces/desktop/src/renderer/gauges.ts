/**
 * What the instruments over the workbench say (`gauges.tsx`), worked out from what each session at work tells of itself
 * (`@sccode/session`, `doing.ts`). Of one session: its context, speed, first words and cache. Of several: whose context is
 * fullest, how fast they write together, how soon each model answers. Of none: the computer alone.
 */

import type { Doings } from './benchrows.ts';
import { handoffAt } from './meters.ts';

/** So many of the fullest contexts, and of the models, are told; so many of a model's latest answers; so many columns of dots. */
const [FULLEST, MODELS] = [3, 3];
export const ANSWERS = 8;
export const COLUMNS = 27;
/** How high a column of dots is. */
export const DOTS = 6;

type Its = NonNullable<Doings[string]['meters']>;
export interface Full {
  readonly session: string;
  /** How full, 0–1; none while no model has answered it, or once its working memory was set aside. */
  readonly share?: number;
  /** Where a handoff is asked for. */
  readonly line: number;
  readonly over: boolean;
}
export interface Waited {
  readonly model: string;
  /** The latest answers, in ms, the newest last. */
  readonly waits: readonly number[];
  /** It takes much longer than another of them. */
  readonly late: boolean;
}
export type Gauges =
  | { readonly kind: 'rest' }
  | { readonly kind: 'single'; readonly session: string; readonly full: Full; readonly its?: Its }
  | { readonly kind: 'many'; readonly count: number; readonly fullest: readonly Full[]; readonly speed: number; readonly models: readonly Waited[] };

const fullOf = (session: string, its: Its | undefined): Full => {
  if (its === undefined || its.context.setAside === true) return { session, line: its === undefined ? 0.8 : handoffAt(its.context.window), over: false };
  const [share, line] = [its.context.used / its.context.window, handoffAt(its.context.window)];
  return { session, share, line, over: share >= line };
};
/** Tokens per second all of them write with, each as its own page says it. */
export const together = (doing: Doings): number => Object.values(doing).reduce((sum, its) => sum + (atTurn(its) ? (its.meters?.speed ?? 0) : 0), 0);
/** A turn of it is under way: a command left running in the background asks nothing of a model. */
const atTurn = (its: Doings[string]): boolean => its.turn !== undefined || its.between === true;

/** Twice as long as the quickest of them, and longer than this. */
const LATE_MS = 2000;
export function gaugesOf(doing: Doings): Gauges {
  const running = Object.entries(doing).filter(([, its]) => atTurn(its));
  if (running.length === 0) return { kind: 'rest' };
  if (running.length === 1) {
    const [session, { meters }] = running[0]!;
    return { kind: 'single', session, full: fullOf(session, meters), ...(meters === undefined ? {} : { its: meters }) };
  }
  const fullest = running
    .map(([session, { meters }]) => fullOf(session, meters))
    .sort((a, b) => Math.round((b.share ?? -1) * 100) - Math.round((a.share ?? -1) * 100) || (a.session < b.session ? -1 : 1))
    .slice(0, FULLEST);
  const by = new Map<string, (readonly [at: number, ms: number])[]>();
  for (const [, { meters }] of running) if (meters !== undefined && meters.waits.length > 0) by.set(meters.model, [...(by.get(meters.model) ?? []), ...meters.waits]);
  const all = [...by].map(([model, waits]) => ({ model, waits: waits.toSorted((a, b) => a[0] - b[0]).slice(-ANSWERS).map(([, ms]) => ms), of: waits.length }));
  const quickest = Math.min(...all.map(({ waits }) => waits.at(-1)!));
  // Those asked most; they stand by name, so that none moves as they are asked.
  const models = all
    .toSorted((a, b) => b.of - a.of)
    .slice(0, MODELS)
    .toSorted((a, b) => (a.model < b.model ? -1 : 1))
    .map(({ model, waits }) => ({ model, waits, late: waits.at(-1)! > LATE_MS && waits.at(-1)! >= quickest * 2 }));
  return { kind: 'many', count: running.length, fullest, speed: together(doing), models };
}

/** How high each column of dots is, 1 to `DOTS`, by the highest there is. */
export function dotsOf(values: readonly number[]): readonly number[] {
  const most = Math.max(...values, 1);
  return values.slice(-COLUMNS).map((value) => Math.max(1, Math.round((value / most) * DOTS)));
}

/** How fast all of them wrote together, each time that changed: no session knows it of the others. */
export function paced(had: readonly number[], doing: Doings): readonly number[] {
  if (!Object.values(doing).some(atTurn)) return had.length === 0 ? had : [];
  const now = Math.round(together(doing));
  return now === 0 || now === had.at(-1) ? had : [...had, now].slice(-COLUMNS);
}
