/**
 * How long an answer may be, as a request says it. When nothing is said, some of the servers behind a
 * service end it at a length of their own: 16,384 tokens, and a model that thought about the page it was to make used
 * all of them before a word was written; asked for more, the same service gave it. So it is said
 * where it is known, and asked for once an answer was cut. A service that refuses the number is asked as before, at once.
 */

import type { Request } from '@sccode/kernel';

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
  /** An answer to a question that asked for `asked` was cut at its limit. */
  cut(asked: number | undefined): void;
  /** The service would not have the length `asked` for, in these `words`, `before` having been refused of this question already: whether there is another to ask it with. */
  refused(asked: number | undefined, words: string, before: number): boolean;
}

/** Tokens a question takes, rather too many than too few: a token is seldom less than three bytes. */
function sizeOf(request: Request): number {
  const pictures = request.messages.reduce((sum, message) => sum + ('parts' in message ? message.parts.filter((part) => part.type === 'image').length : 0), 0);
  return Math.ceil(Buffer.byteLength(request.system + (request.here ?? '') + JSON.stringify(request.tools) + JSON.stringify(request.messages)) / 3) + pictures * PICTURE_TOKENS;
}

/** `known`: the longest answer the model writes, as its settings or the catalogue say; `window`: all it can hold. */
export function openLength(known?: number, window?: number): Length {
  let said = known === undefined ? undefined : Math.min(known, MOST);
  /** Asking for more than was known: until the service refuses it, and only tried once. */
  let more: 'untried' | 'on' | 'refused' = 'untried';
  return {
    ask(request) {
      const most = more === 'on' ? MOST : said;
      if (most === undefined) return undefined;
      const n = window === undefined ? most : Math.min(most, window - sizeOf(request) - MARGIN);
      return n < LEAST && n < most ? undefined : n;
    },
    cut(asked) {
      // Cut at less than was known because the window had no room for it: nothing to learn from.
      if (more === 'untried' && asked === said && (said ?? 0) < MOST) more = 'on';
    },
    refused(asked) {
      if (asked === undefined) return false;
      if (more === 'on') more = 'refused';
      else said = undefined;
      return true;
    },
  };
}

/** Where a length goes with every question, the model's `own`: nothing is asked for beside it until the service refuses it, then the number it names, or half. */
export function ownLength(own: number): Length {
  let less: number | undefined;
  return {
    ask: () => less,
    cut: () => {},
    refused(asked, words, before) {
      const refused = asked ?? own;
      if (refused <= LEAST) return false;
      const named = numbersIn(words).filter((n) => n >= LEAST && n < refused);
      less = named.length > 0 ? Math.max(...named) : Math.max(LEAST, Math.floor(refused / 2));
      return before === 0;
    },
  };
}
/** The numbers a sentence names, not those that are part of a name or an identifier. */
const numbersIn = (words: string): number[] => [...words.matchAll(/(?<![\w.-])(?:\d{1,3}(?:,\d{3})+|\d+)(?!\w)/g)].map(([n]) => Number(n.replaceAll(',', '')));

const ABOUT_LENGTH = /max[_ ]?(?:completion|output|new)?[_ ]?tokens|tokens per min|\bTPM\b|request too large|quota|credits|额度|余额/i;
/** Whether a refusal may be for the length asked for, by its words: a number over the model's own, over what may be spent in a minute, or over what is left to spend (some set the whole length aside beforehand). */
export const refusesLength = (words: string): boolean => ABOUT_LENGTH.test(words);
