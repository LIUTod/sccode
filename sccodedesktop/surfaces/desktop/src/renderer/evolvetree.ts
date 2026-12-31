/**
 * What grew here as the rows of a tree: what is remembered at the left of the trunk, what was learnt at its right, the
 * latest at the top. More than a page holds stands on boughs, one for each project, and one before them for what came
 * or changed in the last days; an opened one shows its first rows, and all of them once asked for. Pure: it is drawn by
 * `windows/evolved.tsx`.
 */

import type { LimbKind, LimbState, LimbView } from '@sccode/session/protocol';

export type Side = 'left' | 'right';
export const sideOf = (kind: LimbKind): Side => (kind === 'note' || kind === 'rule' ? 'left' : 'right');

/** Which of them are shown. */
export type Sift = 'all' | LimbState;

/** With more branches than this they stand on boughs. */
export const MANY = 16;
/** So many rows of an opened bough are shown at first. */
export const FIRST = 5;
const WEEK_MS = 7 * 24 * 60 * 60_000;

export interface Bough {
  /** `week`, `all` (what is for every project), or a project's folder. */
  readonly id: string;
  readonly limbs: readonly LimbView[];
}

export interface TreeRow {
  readonly key: string;
  readonly left?: LimbView;
  readonly right?: LimbView;
  /** The head of a bough, and the side it grows to. */
  readonly bough?: Bough;
  readonly side?: Side;
  /** Of an opened bough: which one, and which of its rows it is, from its head on. */
  readonly on?: string;
  readonly step?: number;
  /** The rest of a bough, not shown: the bough, and how many there are. */
  readonly more?: { readonly bough: string; readonly count: number };
}

/** The latest first; two of one moment keep one order, whichever way they come. */
const latest = (one: LimbView, other: LimbView): number => (one.at === other.at ? (one.id < other.id ? -1 : 1) : one.at < other.at ? 1 : -1);
const ORDER: Readonly<Record<LimbState, number>> = { trying: 0, on: 1, cut: 2 };
/** The one that is opened, and the state it was opened in: cut, or put back, it stays where it stands until it is closed. */
export interface Held {
  readonly id: string;
  readonly state: LimbState;
}
const stateOf = (limb: LimbView, held: Held | undefined): LimbState => (limb.id === held?.id ? held.state : limb.state);
/** On a bough: what is being proved, what is in use, what was cut. */
const within =
  (held: Held | undefined) =>
  (one: LimbView, other: LimbView): number =>
    ORDER[stateOf(one, held)] - ORDER[stateOf(other, held)] || latest(one, other);

/** Two and two, left and right, none of them out of its turn. */
function paired(limbs: readonly LimbView[]): TreeRow[] {
  const rows: { key: string; left?: LimbView; right?: LimbView }[] = [];
  for (const limb of limbs) {
    const last = rows.at(-1);
    const side = sideOf(limb.kind);
    if (last !== undefined && last[side] === undefined) last[side] = limb;
    else rows.push({ key: limb.id, [side]: limb });
  }
  return rows;
}

/** The two sides filled from the top, each in its own order: no room is lost where one side has more. */
function sided(limbs: readonly LimbView[]): TreeRow[] {
  const [left, right] = (['left', 'right'] as const).map((side) => limbs.filter((one) => sideOf(one.kind) === side)) as [LimbView[], LimbView[]];
  return Array.from({ length: Math.max(left.length, right.length) }, (_, n) => ({ key: (left[n] ?? right[n])!.id, ...(left[n] === undefined ? {} : { left: left[n] }), ...(right[n] === undefined ? {} : { right: right[n] }) }));
}

/** What came or changed in the last seven days, where that is not all there is; then the projects, the one with the most first. */
export function boughsOf(limbs: readonly LimbView[], now: Date, held?: Held): Bough[] {
  const by = new Map<string, LimbView[]>();
  for (const limb of limbs) by.set(limb.project ?? 'all', [...(by.get(limb.project ?? 'all') ?? []), limb]);
  const since = new Date(now.getTime() - WEEK_MS).toISOString();
  const week = limbs.filter((one) => one.changed >= since);
  const all = [...by].map(([id, its]): Bough => ({ id, limbs: its.sort(within(held)) })).sort((one, other) => other.limbs.length - one.limbs.length || (one.id < other.id ? -1 : 1));
  return week.length === 0 || week.length === limbs.length ? all : [{ id: 'week', limbs: week.sort(within(held)) }, ...all];
}

const both = ({ left, right }: TreeRow): number => (left === undefined ? 0 : 1) + (right === undefined ? 0 : 1);

/** The rows of what is shown. `open`: the boughs that are; `whole`: those shown to their last row; `found`: they were looked for by words, and stand together. */
export function rowsOf(limbs: readonly LimbView[], { open, whole, found, held }: { readonly open: readonly string[]; readonly whole: readonly string[]; readonly found: boolean; readonly held?: Held | undefined }, now: Date): TreeRow[] {
  if (limbs.length <= MANY) return paired([...limbs].sort(latest));
  if (found) return sided([...limbs].sort(within(held)));
  return boughsOf(limbs, now, held).flatMap((bough, n): TreeRow[] => {
    const head: TreeRow = { key: `bough ${bough.id}`, bough, side: n % 2 === 0 ? 'left' : 'right' };
    if (!open.includes(bough.id)) return [head];
    const its = sided(bough.limbs).map((row, step): TreeRow => ({ ...row, key: `${bough.id} ${row.key}`, on: bough.id, step }));
    // One more is no longer than the line that would say so.
    if (its.length <= FIRST + 1 || whole.includes(bough.id)) return [head, ...its];
    const first = its.slice(0, FIRST);
    return [head, ...first, { key: `more ${bough.id}`, step: FIRST, more: { bough: bough.id, count: bough.limbs.length - first.reduce((sum, row) => sum + both(row), 0) } }];
  });
}

/** Those of a state whose words hold every one looked for; `said`: what can be found of one. */
export const sifted = (limbs: readonly LimbView[], sift: Sift, words: readonly string[], said: (limb: LimbView) => string, held?: Held): readonly LimbView[] =>
  sift === 'all' && words.length === 0
    ? limbs
    : limbs.filter((limb) => {
        if (sift !== 'all' && stateOf(limb, held) !== sift) return false;
        const text = words.length === 0 ? '' : said(limb).toLowerCase();
        return words.every((word) => text.includes(word));
      });

/** What has to be open for one to be seen: its bough, and all of it where it stands further down. */
export function wayTo(limb: LimbView, limbs: readonly LimbView[], now: Date): { readonly open?: string; readonly whole?: string } {
  if (limbs.length <= MANY) return {};
  const bough = boughsOf(limbs, now).find((one) => one.id === (limb.project ?? 'all'))!;
  const at = sided(bough.limbs).findIndex((row) => row.left?.id === limb.id || row.right?.id === limb.id);
  return at < FIRST ? { open: bough.id } : { open: bough.id, whole: bough.id };
}

/** A piece of the trunk, a little wider at its foot than at its head. */
export function trunkOf(n: number, of: number): string {
  const [head, foot] = [n, n + 1].map((at) => 0.7 + (at / of) * 2.1) as [number, number];
  const round = (x: number): string => String(Math.round(x * 100) / 100);
  return `M${round(56 - head)} 0H${round(56 + head)}L${round(56 + foot)} 48H${round(56 - foot)}Z`;
}
