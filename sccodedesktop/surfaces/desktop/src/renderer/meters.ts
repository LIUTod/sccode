/**
 * The session's meters as the window says them (what they are read from: `@sccode/session/meters`), a budget's purse,
 * and how numbers are written.
 */

import { roomIn } from '@sccode/session/handoff';
import { answered, metersFrom, noAnswers, read, standsAt, type Meters } from '@sccode/session/meters';
import { missing, noneMissed, type Missed } from '@sccode/session/missed';
import { tokensOf } from '@sccode/session/transcript';

import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

export type { Meters };
const answersIn = scanned(noAnswers, answered);
export const metersOf = (lines: readonly Line[], window: number): Meters => metersFrom(answersIn(lines), window);
/** Where the rest of what was read went, that did not come from the cache. */
export const missedOf: (lines: readonly Line[]) => Missed = scanned(noneMissed, missing);

/**
 * How full the context stood after each of these turns, of the window as it is now; undefined where nothing was asked
 * since what came before was handed over. `handed`: a handoff was written in it.
 */
export interface Stood {
  readonly n: number;
  readonly share: number | undefined;
  readonly handed: boolean;
}
export function courseOf(lines: readonly Line[], turns: readonly number[], window: number): readonly Stood[] {
  const answers = answersIn(lines);
  return turns.map((n) => {
    const { last, setAside } = standsAt(answers, n);
    return { n, share: setAside ? undefined : last === undefined ? 0 : (read(last) + (last.out ?? 0)) / window, handed: answers.handed.has(n) };
  });
}

/** The course as it is now, by the objects of the one before where they say the same: what is drawn of it is drawn again only where it changed. */
export function keptCourse(was: readonly Stood[], now: readonly Stood[]): readonly Stood[] {
  const kept = now.map((one, at) => {
    const had = was[at];
    return had !== undefined && had.n === one.n && had.share === one.share && had.handed === one.handed ? had : one;
  });
  return kept.length === was.length && kept.every((one, at) => one === was[at]) ? was : kept;
}

const COMPACT = {
  zh: new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }),
  en: new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }),
};

/** 8339, 5.7 万, 1.2 亿; in English 8339, 57.3K, 1.2M. Below ten thousand, the whole number. */
export const tokens = (n: number): string => {
  if (n < 10_000) return String(n);
  const language = getPrefs().language;
  const short = COMPACT[language].format(n);
  // Chinese puts a space before its unit here, as the rest of the window writes numbers with units.
  return language === 'zh' ? short.replace(/(\d)(?=\D+$)/, '$1 ') : short;
};

/** The same, said to be near only when it is counted by length. */
export const nearly = (n: number, estimated: boolean | undefined): string => (estimated === true ? t('约 {n}', { n: tokens(n) }) : tokens(n));

/** 0.8 s, 12 s. */
export const seconds = (ms: number): string => t('{n} 秒', { n: ms < 10_000 ? Math.max(0.1, ms / 1000).toFixed(1) : Math.round(ms / 1000) });

/** Share of a window at which the session asks the model for a handoff; the meters of the context warn from here. */
export const handoffAt = (window: number): number => roomIn(window) / window;
/** Of a budget they warn from this share. */
export const NEARLY = 0.8;

/** Whole percent of a share, never 100 before it is full. */
export const percent = (share: number): number => (share >= 1 ? 100 : Math.min(99, Math.round(share * 100)));

/** This session's purse: the last budget set, and what was spent since, `beside` its record too (members, side questions). */
export function purseOf(lines: readonly Line[], beside = 0): { limit?: number; spent: number } {
  const { budget, spent } = spendingIn(lines);
  return { ...(budget === undefined ? {} : { limit: budget.tokens }), spent: spent + beside };
}
const spendingIn = scanned<{ budget: { readonly tokens: number; readonly from: number } | undefined; spent: number; readonly each: { readonly line: number; readonly tokens: number }[] }>(
  () => ({ budget: undefined, spent: 0, each: [] }),
  (seen, line) => {
    const since = ({ line: at }: { readonly line: number }): boolean => seen.budget === undefined || at > seen.budget.from;
    if (line.kind === 'set' && line.what === 'budget') {
      seen.budget = (line.to ?? undefined) as typeof seen.budget;
      seen.spent = seen.each.filter(since).reduce((sum, { tokens }) => sum + tokens, 0);
    }
    if (line.kind !== 'model') return;
    const one = { line: line.line, tokens: tokensOf(line) };
    seen.each.push(one);
    if (since(one)) seen.spent += one.tokens;
  },
);

/**
 * What each part of the context comes to: the weights the core gives by length, scaled to what the service counted for
 * the whole (`used`), so the parts add up to it. Before there is a count, the weights as they are.
 */
export function sharesOf(weights: readonly number[], used: number): { readonly tokens: number; readonly share: number }[] {
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => {
    const share = whole === 0 ? 0 : weight / whole;
    return { share, tokens: used === 0 ? weight : Math.round(share * used) };
  });
}
