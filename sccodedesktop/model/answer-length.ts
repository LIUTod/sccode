/**
 * How long an answer may be, as a request says it. When nothing is said, some of the servers behind a
 * service end it at a length of their own: 16,384 tokens, and a model that thought about the page it was to make used
 * all of them before a word was written; asked for more, the same service gave it. So it is said
 * where it is known, and asked for once an answer was cut. A service that refuses the number is asked again at once:
 * with the one it names, or less, down to what was known.
 */

import type { Request } from '@sccode/kernel';

import { OF_TIME_OR_ACCOUNT } from './wire/errors.ts';

/** More is never asked for: some services count what is asked for against what may be spent in a minute, used or not. */
const MOST = 65_536;
/** With less room than this nothing is said: the service and the conversation's own limit decide. */
const LEAST = 4_096;
/** Kept free of the window besides, for what the count below misses. */
const MARGIN = 2_000;
const PICTURE_TOKENS = 1_500;

export interface Length {
  /** The length to ask for with this question; undefined: nothing is said. */
  ask(request: Request): number | undefined;
  /** The question did not fit together with the length `asked` for: a smaller one to ask it with; undefined: nothing is said. */
  smaller(request: Request, asked: number): number | undefined;
  /** An answer to a question that asked for `asked` was cut at its limit. */
  cut(asked: number | undefined): void;
  /** The service would not have the length `asked` for, in these `words`, `before` having been refused of this question already: whether there is another to ask it with. */
  refused(asked: number | undefined, words: string, before: number): boolean;
}

/**
 * Tokens a question takes by its length, rather too many than too few: a token is seldom less than three bytes, though
 * often more (a Chinese character is three, and to some services 0.6 of a token). So this is gone by only where the
 * service has not counted the conversation (`Request.tokens`), or counted it as less than it takes.
 */
function byLength(request: Request): number {
  const pictures = request.messages.reduce((sum, message) => sum + ('parts' in message ? message.parts.filter((part) => part.type === 'image').length : 0), 0);
  return Math.ceil(Buffer.byteLength(request.system + (request.here ?? '') + JSON.stringify(request.tools) + JSON.stringify(request.messages)) / 3) + pictures * PICTURE_TOKENS;
}

/**
 * `known`: the longest answer the model writes, as its settings or the catalogue say; `window`: all it can hold; `own`: the
 * length that goes with a question when nothing is said, over a protocol that has one with each.
 */
export function openLength(known?: number, window?: number, own?: number): Length {
  let said = known === undefined ? undefined : Math.min(known, MOST);
  /** More than was known, asked for once an answer was cut: less each time the service refuses it, and none once it refuses all of it. */
  let more: number | 'untried' | 'refused' = 'untried';
  const beside = (tokens: () => number): number | undefined => {
    const most = typeof more === 'number' ? more : said;
    if (most === undefined) return undefined;
    const n = window === undefined ? most : Math.min(most, window - tokens() - MARGIN);
    return n < LEAST && n < most ? (own === undefined ? undefined : Math.min(most, LEAST)) : n;
  };
  return {
    ask: (request) => beside(() => request.tokens ?? byLength(request)),
    smaller(request, asked) {
      const less = beside(() => byLength(request));
      return less !== undefined && less < asked ? less : undefined;
    },
    cut(asked) {
      // Cut at less than was known because the window had no room for it: nothing to learn from.
      if (more === 'untried' && asked === said && (said ?? 0) < MOST) more = MOST;
    },
    refused(asked, words, before) {
      // Nothing was said, though there is a length to say: what is known did not fit together with the question.
      if (asked === undefined && said !== undefined) return false;
      const refused = asked ?? own;
      if (refused === undefined) return false;
      const least = said ?? own;
      if (more !== 'untried' && refused > (least ?? 0)) {
        // With nothing known there is nothing to come down to: half could be less than the service gives unasked.
        const less = ofTheModel(words) ? (namedIn(words, refused) ?? (least === undefined ? 0 : Math.floor(refused / 2))) : 0;
        if (typeof more === 'number') more = less > (least ?? 0) ? Math.min(more, less) : 'refused';
        return true;
      }
      if (own === undefined) {
        said = undefined;
        return true;
      }
      if (refused <= LEAST) return false;
      said = Math.max(LEAST, (ofTheModel(words) ? namedIn(words, refused) : undefined) ?? Math.floor(refused / 2));
      return ofTheModel(words) || before === 0;
    },
  };
}

/** Where a length goes with every question, the model's `own`: nothing is asked for beside it until the service refuses it, then the number it names, or half. */
export function ownLength(own: number): Length {
  let less: number | undefined;
  return {
    ask: () => less,
    smaller: () => undefined,
    cut: () => {},
    refused(asked, words, before) {
      const refused = asked ?? own;
      if (refused <= LEAST) return false;
      less = namedIn(words, refused) ?? Math.max(LEAST, Math.floor(refused / 2));
      return before === 0;
    },
  };
}
/** The length a refusal names in place of the one `refused`: the largest number under it, not one that is part of a name or an identifier. */
function namedIn(words: string, refused: number): number | undefined {
  const named = [...words.matchAll(/(?<![\w.-])(?:\d{1,3}(?:,\d{3})+|\d+)(?!\w)/g)].map(([n]) => Number(n.replaceAll(',', ''))).filter((n) => n >= LEAST && n < refused);
  return named.length === 0 ? undefined : Math.max(...named);
}

const MAX_TOKENS = /max[_ ]?(?:completion|output|new)?[_ ]?tokens/i;
const ABOUT_LENGTH = new RegExp(`${MAX_TOKENS.source}|tokens per min|\\bTPM\\b|request too large|quota|credits|额度|余额`, 'i');
/** Whether a refusal may be for the length asked for, by its words: a number over the model's own, over what may be spent in a minute, or over what is left to spend (some set the whole length aside beforehand). */
export const refusesLength = (words: string): boolean => ABOUT_LENGTH.test(words);
/** Whether it is over how long the model answers, not over what may be spent. */
const ofTheModel = (words: string): boolean => MAX_TOKENS.test(words) && !OF_TIME_OR_ACCOUNT.test(words.toLowerCase());
/** Whether a refusal is over the tokens of the last minute, which passes by itself: not where this one question is more than a minute has. */
export function passesByItself(words: string): boolean {
  if (!/tokens per min|\bTPM\b/i.test(words) || /too large/i.test(words)) return false;
  const said = (name: RegExp): number => Number(name.exec(words)?.[1]?.replaceAll(',', ''));
  // Where either is not said, it is no number, and none is more than the other.
  return !(said(/\brequested:? ?(\d[\d,]*)/i) > said(/\blimit(?: of|:)? ?(\d[\d,]*)/i));
}
