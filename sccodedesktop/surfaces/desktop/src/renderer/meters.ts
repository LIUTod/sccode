/**
 * The session's meters, read from its record: how full the model's context is, how soon its last answer began, how
 * fast it writes, and how much of what it read came from the service's cache. A number the services did not report is
 * left out, but for the size of the context: counted by length then, and marked so.
 */

import { roomIn } from '@sccode/session/handoff';
import { tokensOf } from '@sccode/session/transcript';

import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

type ModelLine = Extract<Line, { kind: 'model' }>;

export interface Meters {
  /**
   * Tokens the last question and its answer took, of the window, in the conversation as it stands: after an undo, what
   * they were where it went back to. `setAside`: working memory was set aside after that
   * question, so how much the next one takes is not known until it is asked (`used` is 0 then). `estimated`: counted
   * by length, the service having said nothing. `missed`: a handoff was asked for since, and none came of it.
   */
  readonly context: { readonly used: number; readonly window: number; readonly setAside?: true; readonly missed?: true; readonly estimated?: true };
  /** From the last question to the first thing streamed back, in ms. */
  readonly firstMs?: number;
  /** Tokens written per second over the last few answers, the wait before each left out. */
  readonly speed?: number;
  /** Share of everything read that came from the cache, over the whole session (0–1). */
  readonly hit?: number;
}

/** Answers the speed is taken over: enough to be steady, few enough to follow a change of model. */
const RECENT = 5;

interface Standing {
  readonly last: ModelLine | undefined;
  readonly setAside: boolean;
  readonly missed?: true;
}
interface Answers {
  /** By turn, how it stood last in it: the last question that said what it read, whether the working memory was set aside since, and whether it was to be and was not. */
  readonly turns: Map<number, Standing>;
  /** The turns in which it was set aside. */
  readonly handed: Set<number>;
  turn: number;
  firstMs: number | undefined;
  /** The last few that wrote something. */
  readonly recent: ModelLine[];
  /** The service says what its cache gave: one that never reports it has no share. */
  reported: boolean;
  total: number;
  cached: number;
}
const read = (call: ModelLine): number => (call.in ?? 0) + (call.cacheRead ?? 0) + (call.cacheWrite ?? 0);
const standsAt = (seen: Answers, turn: number): Standing => seen.turns.get(turn) ?? { last: undefined, setAside: false };
const answersIn = scanned<Answers>(
  () => ({ turns: new Map(), handed: new Set(), turn: 0, firstMs: undefined, recent: [], reported: false, total: 0, cached: 0 }),
  (seen, line) => {
    if (line.kind === 'turn-start') seen.turns.set((seen.turn = line.n), standsAt(seen, line.after));
    if (line.kind === 'undo') seen.turn = line.to;
    if (line.kind === 'forgot') {
      seen.turns.set(seen.turn, { last: undefined, setAside: true });
      seen.handed.add(seen.turn);
    }
    if (line.kind !== 'model') return;
    // Of the conversation as it is, not told in short for a handoff.
    // What the service counted is not displaced by an estimate (an answer stopped half way).
    const stood = standsAt(seen, seen.turn);
    // Until what was set aside is written after it.
    if (line.handoff === true) seen.turns.set(seen.turn, { ...stood, missed: true });
    const before = stood.last;
    if (read(line) > 0 && line.handoff !== true && (line.estimated !== true || before === undefined || before.estimated === true)) seen.turns.set(seen.turn, { last: line, setAside: false, ...(stood.missed === undefined ? {} : { missed: true }) });
    seen.firstMs = line.firstMs ?? seen.firstMs;
    if (line.estimated === true) return;
    if ((line.out ?? 0) > 0 && line.ms !== undefined && seen.recent.push(line) > RECENT) seen.recent.shift();
    seen.reported ||= line.cacheRead !== undefined;
    seen.total += read(line);
    seen.cached += line.cacheRead ?? 0;
  },
);

export function metersOf(lines: readonly Line[], window: number): Meters {
  const answers = answersIn(lines);
  const { firstMs, recent, reported, total, cached } = answers;
  const { last, setAside, missed } = standsAt(answers, answers.turn);
  const used = last === undefined || setAside ? 0 : read(last) + (last.out ?? 0);
  let written = 0;
  let writing = 0;
  for (const call of recent) {
    written += call.out ?? 0;
    writing += call.ms! - (call.firstMs ?? 0);
  }
  const speed = writing >= 50 ? (written / writing) * 1000 : undefined;
  const hit = reported && total > 0 ? cached / total : undefined;
  return {
    context: { used, window, ...(missed === undefined ? {} : { missed }), ...(setAside ? { setAside: true as const } : last?.estimated === true ? { estimated: true as const } : {}) },
    ...(firstMs === undefined ? {} : { firstMs }),
    ...(speed === undefined ? {} : { speed }),
    ...(hit === undefined ? {} : { hit }),
  };
}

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
