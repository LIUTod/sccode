/**
 * How hard a model is told to think, as its service takes it. The catalogue says which levels a model has, and services
 * that pass a model on may take fewer, or none; a model known by a similar name only (`session/levels.ts`) may have
 * others. A service that refuses the level is asked the same question at once with the nearest one left, and what it
 * refused is not sent, nor offered, while the program runs.
 */

import type { Message } from '@sccode/home/format';
import type { Request } from '@sccode/kernel';

import type { ChatProvider } from './wire/provider.ts';
import { LEVELS, levelsOf, nearestOf, standardOf, type ThinkingEffort, type ThinkingWays } from './wire/thinking.ts';

export interface Depth {
  /** The provider with the level this question is asked with, or another. */
  of(provider: ChatProvider, level?: ThinkingEffort): ChatProvider;
  /** The level it is asked with; undefined: nothing is said of thinking. */
  readonly level: ThinkingEffort | undefined;
  /** Refused, in these words: whether there is something else to ask with. */
  refused(words: string): boolean;
}

/** What a service was found not to take: these levels, a summary of the thinking asked for with them, or anything said of thinking at all. */
export interface Refused {
  readonly levels: Set<ThinkingEffort>;
  summary: boolean;
  all: boolean;
}
export const noneRefused = (): Refused => ({ levels: new Set(), summary: false, all: false });

const ABOUT_THINKING = /reasoning|thinking|think value|effort|budget_tokens|output_config/i;
const ABOUT_SUMMARY = /\bsummar(?:y|ies)\b/i;
/** The levels a refusal names besides the one it refuses: those the service takes. */
const namedIn = (words: string): readonly ThinkingEffort[] => LEVELS.filter((level) => level !== 'on' && new RegExp(`["'\`‘“]${level === 'off' ? 'none' : level}["'\`’”]`, 'i').test(words));

/**
 * `chosen`: as the person or the settings have it; without one, the usual one of those it has. `ways` undefined: nothing
 * is known of the model, and what was chosen is sent as it is.
 */
export function openDepth(chosen: ThinkingEffort | undefined, ways: ThinkingWays | undefined, protocol: string, known: Refused = noneRefused()): Depth {
  const all = ways === undefined ? undefined : levelsOf(ways, protocol);
  const left = (): readonly ThinkingEffort[] | undefined => all?.filter((level) => !known.levels.has(level));
  const now = (): ThinkingEffort | undefined => {
    if (known.all) return undefined;
    const levels = left();
    if (levels === undefined) return chosen === undefined || known.levels.has(chosen) ? undefined : chosen;
    // Where there is nothing to choose there is nothing to send.
    if (all?.length === 1 && all[0] === 'on') return undefined;
    return chosen === undefined ? standardOf(levels) : nearestOf(levels, chosen);
  };
  return {
    of: (provider, level = now()) => {
      const asked = known.summary ? (provider.withoutThinkingSummary?.() ?? provider) : provider;
      return level === undefined ? asked : asked.withThinking(level, ways);
    },
    get level() {
      return now();
    },
    refused(words) {
      const level = now();
      // Some name only the values: the one refused, and those there are.
      if (level === undefined || !(ABOUT_THINKING.test(words) || namedIn(words).length > 1)) return false;
      if (protocol === 'openai_responses' && !known.summary && ABOUT_SUMMARY.test(words)) return (known.summary = true);
      known.levels.add(level);
      const named = namedIn(words).filter((one) => one !== level);
      if (named.length > 0) for (const other of LEVELS) if (other !== 'on' && !named.includes(other)) known.levels.add(other);
      // One after another would be a question each: what is refused twice is taken for refused whatever it says.
      if (named.length === 0 && known.levels.size > 1) known.all = true;
      return true;
    },
  };
}

/** A level for a whole conversation, and the messages (by their place) before which it is told of another. */
export interface Between {
  readonly whole: ThinkingEffort;
  readonly before: ReadonlyMap<number, ThinkingEffort>;
}

const isDegree = (level: string | undefined): level is ThinkingEffort => level !== 'off' && level !== 'on' && (LEVELS as readonly string[]).includes(level ?? '');

/**
 * A change of the level as a service takes it that says it can be told between the messages: the request keeps the one
 * its conversation began with, and what it has read holds. Each change stands before the first words after the answer
 * that came before it, in every later question as in the first. Where there are no such words (changed between a call
 * and what came of it), or thinking was turned on or off, the request has the level from there on. Undefined: there is
 * nothing to tell between.
 */
export function levelsBetween(thought: Request['thought'], now: ThinkingEffort | undefined, messages: readonly Message[]): Between | undefined {
  if (thought === undefined) return undefined;
  const before = new Map<number, ThinkingEffort>();
  let whole: string | undefined;
  let last: string | undefined;
  for (const { thinking, from } of [...thought, { thinking: now, from: messages.length }]) {
    if (thinking === last) continue;
    let at = from;
    while (at > 0 && messages[at - 1]!.role === 'user') at -= 1;
    if (isDegree(last) && isDegree(thinking) && at < from) before.set(at, thinking);
    else {
      whole = thinking;
      before.clear();
    }
    last = thinking;
  }
  return before.size === 0 ? undefined : { whole: whole as ThinkingEffort, before };
}
