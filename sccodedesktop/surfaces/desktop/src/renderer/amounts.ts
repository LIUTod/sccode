/** Amounts of tokens somebody sets: read as they are typed, and said as they were set. */

import { t } from './i18n.ts';
import { tokens } from './meters.ts';

/** Thousands, millions, thousand millions, and the Chinese ten thousand and hundred million, each in both its forms. */
const UNITS: readonly (readonly [RegExp, number])[] = [
  [/k/i, 1000],
  [/m/i, 1_000_000],
  [/b/i, 1_000_000_000],
  [/[\u4e07\u842c]/, 10_000],
  [/[\u4ebf\u5104]/, 100_000_000],
];
/** A number of tokens as a person types one: `200,000`, `20 万`, `200k`; undefined when it is none. */
export function amountOf(typed: string): number | undefined {
  const found = /^(\d+(?:\.\d+)?)\s*([kmb\u4e07\u842c\u4ebf\u5104]?)$/i.exec(typed.trim().replace(/[,\uff0c]/g, ''));
  if (found === null) return undefined;
  const amount = Math.round(Number(found[1]) * (UNITS.find(([unit]) => unit.test(found[2]!))?.[1] ?? 1) * 1000) / 1000;
  return Number.isInteger(amount) && amount > 0 ? amount : undefined;
}

export const grouped = (n: number): string => n.toLocaleString('en-US');
/** Whether an amount is the same number when it is shortened: 200,000 is, 200,400 is not. */
export const isRound = (n: number): boolean => amountOf(tokens(n)) === n;
/** Shortened, where that is the same number. */
export const amountIn = (n: number): string => (isRound(n) ? tokens(n) : grouped(n));
/** An amount somebody set, as it was set: it is no reading, and two of them are never said alike. */
export const budgetWords = (budget: number): string => t('{n} token', { n: amountIn(budget) });
