/**
 * Another model answered in place of the session's own, or could not:
 * said once a turn, where in the conversation it happened.
 */

import { FAILURES } from './failures.ts';
import { t } from './i18n.ts';
import { tokens } from './meters.ts';
import { scanned } from './scanned.ts';
import type { Line } from './store.ts';
import { modelName } from './switches.ts';

type ModelLine = Extract<Line, { kind: 'model' }>;

/** A line that says so: the first a turn's stand-in answered, or the one where it was not asked. */
export type StandInLine = ModelLine & ({ readonly standIn: NonNullable<ModelLine['standIn']> } | { readonly noStandIn: NonNullable<ModelLine['noStandIn']> });

export const standInsIn = (lines: readonly Line[]): ReadonlyMap<number, readonly StandInLine[]> => seenIn(lines).found;
const seenIn = scanned<{ readonly found: Map<number, readonly StandInLine[]>; turn: number }>(
  () => ({ found: new Map(), turn: 0 }),
  (seen, line) => {
    if (line.kind === 'turn-start') seen.turn = line.n;
    // One that found the conversation too long answered nothing: the line after it says so.
    if (line.kind === 'model' && line.finish !== 'full' && (line.standIn?.error !== undefined || line.noStandIn !== undefined)) seen.found.set(seen.turn, [...(seen.found.get(seen.turn) ?? []), line as StandInLine]);
  },
);

/** What the failed one is said to have failed with; how the other one's answer ended when it gave none. */
const FAILED: ReadonlySet<string | undefined> = new Set(['other', 'unavailable', 'refused']);

export function standInWords({ standIn, noStandIn, finish }: ModelLine, titled: (name: string) => string = (name) => name): string {
  // Not asked, or taken back again: that is all there is to say.
  if (noStandIn !== undefined) return t('备用模型 {by} 最多读取 {window}，当前对话约 {used}，因此未使用', { by: titled(modelName(noStandIn.by)), window: tokens(noStandIn.window), used: tokens(noStandIn.used) });
  if (standIn === undefined) return '';
  const said = { of: titled(modelName(standIn.of)), by: titled(modelName(standIn.by)), why: t(FAILURES[standIn.why ?? 'other'].title) };
  return FAILED.has(finish) ? t('{of} 无法使用（{why}），备用模型 {by} 也未能回复', said) : t('{of} 无法使用（{why}），本轮由备用模型 {by} 继续', said);
}
