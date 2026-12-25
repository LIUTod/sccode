/** What the usage window draws, worked out from the host's sums (`session/usage.ts`): scales, shares, what is folded. */

import type { UsageDay } from '@sccode/session/protocol';

type Sum = Omit<UsageDay, 'day'>;

/** Where the scale of the columns ends: a round figure no less than the most, so its half is one worth reading too. */
export function scaleOf(most: number): number {
  if (most <= 1) return 1;
  const unit = 10 ** Math.floor(Math.log10(most));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => step * unit >= most) ?? 10) * unit;
}

/** More than this many times the most any other day came to: far above them. */
const FAR = 2;
/** A label of a cut day needs about this part of the chart at its narrowest. */
const LABEL = 0.2;
/**
 * The days far above all others, two at most and never more than a third of those used: drawn cut, with their figure, on
 * a scale that ends with the others, so that those can still be told apart. `high`: its figure stands a line higher, the
 * other's being beside it.
 */
export function cutOf(days: readonly Pick<UsageDay, 'tokens'>[]): { readonly top: number; readonly cut: ReadonlyMap<number, { readonly high: boolean }> } {
  const used = days.map(({ tokens }, at) => ({ tokens, at })).filter((day) => day.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  const count = [2, 1].find((n) => used.length >= 3 * n && used[n - 1]!.tokens > FAR * used[n]!.tokens) ?? 0;
  const [one, other] = used.slice(0, count).map((day) => day.at).sort((a, b) => a - b);
  const cut = new Map<number, { readonly high: boolean }>();
  if (one !== undefined) cut.set(one, { high: other !== undefined && (other - one) / days.length < LABEL });
  if (other !== undefined) cut.set(other, { high: false });
  return { top: scaleOf(used[count]?.tokens ?? 0), cut };
}

/** The part of all that was read that came from the cache; undefined where no service said. */
export function cacheShare(sum: Sum): number | undefined {
  if (sum.cached === 0 && sum.kept === 0) return undefined;
  return sum.cached / (sum.read + sum.cached + sum.kept);
}

export type Kind = 'cached' | 'kept' | 'read' | 'written';
const KINDS: readonly Kind[] = ['cached', 'kept', 'read', 'written'];
/** What the tokens were: read from the cache, put into it, read anew, written. */
export const madeOf = (sum: Sum): { readonly part: Kind; readonly tokens: number; readonly share: number }[] => KINDS.filter((part) => sum[part] > 0).map((part) => ({ part, tokens: sum[part], share: sum[part] / sum.tokens }));

/** How strong a day is drawn, of four, by its place among the days with any use, so that one day of a great deal does not pale the others; 0 where there was none. */
export function inksOf(days: readonly Pick<UsageDay, 'tokens'>[]): number[] {
  const used = days.map((day) => day.tokens).filter((n) => n > 0).sort((a, b) => b - a);
  return days.map(({ tokens }) => (tokens === 0 ? 0 : 4 - Math.floor((used.indexOf(tokens) / used.length) * 4)));
}

/** Earlier days with use there must be before today is held against them. */
const ENOUGH = 3;
/**
 * How the last of the days, today, compares: what a day came to before it, of the days with any use, and how many times
 * that today is. Undefined where there are too few to say.
 */
export function paceOf(days: readonly UsageDay[]): { readonly mean?: number; readonly days: number; readonly times?: number } {
  const before = days.slice(0, -1).filter((day) => day.tokens > 0);
  if (before.length === 0) return { days: 0 };
  const mean = before.reduce((sum, day) => sum + day.tokens, 0) / before.length;
  const today = days.at(-1)!.tokens;
  return { mean, days: before.length, ...(before.length < ENOUGH || today < mean ? {} : { times: today / mean }) };
}

/** Rows with the most first: so many of them, and what the others come to. */
export function folded<T extends { readonly tokens: number }>(rows: readonly T[], most: number, all: boolean): { readonly shown: readonly T[]; readonly rest?: { readonly count: number; readonly tokens: number } } {
  if (all || rows.length <= most + 1) return { shown: rows };
  const rest = rows.slice(most);
  return { shown: rows.slice(0, most), rest: { count: rest.length, tokens: rest.reduce((sum, row) => sum + row.tokens, 0) } };
}
