/**
 * The messages that wait over the input (`queue.tsx`): those that join the turn at work before the model's next
 * question, and those for after it. Each is there from the moment it is said until the conversation has it, never in
 * both and never in neither. Pure.
 */

import type { Notice } from '@sccode/session/protocol';
import type { Spoken } from '@sccode/session/spoken';

import { readComments } from './comments.ts';
import { splitQuotes } from './inputs.ts';
import { sentWith, type ElementSent, type FileSent } from './pointing.ts';
import type { Line } from './store.ts';

export type LaterView = Extract<Notice, { notice: 'later' }>['later'][number];
export type Part = Spoken['parts'][number];

/** One the person asked to have heard at once. */
export interface Asked {
  readonly key: string;
  /** Its number among those for after the turn; absent: it was one that joins. */
  readonly n?: number;
  readonly text: string;
  readonly parts?: readonly Part[];
  /** When it was asked for. */
  readonly since: string;
  /** The answer came. */
  readonly over: boolean;
}

/**
 * What a message waits for: the end of the answer being written, or of the step at work; nothing any more, the next
 * question takes it; the end of the turn; or the person, since a turn that was stopped or failed sends none.
 */
export type Waits = 'answer' | 'step' | 'joining' | 'after' | 'unsent';

export interface WaitRow {
  /** The same for as long as it is there, also when one for later joins the turn. */
  readonly key: string;
  readonly text: string;
  readonly parts: readonly Part[];
  readonly state: Waits;
  /** Where it is held: among those that join, or those for later. */
  readonly at?: string;
  readonly n?: number;
  /** It can be asked for at once. */
  readonly now: boolean;
  /** It can be taken back: not once the answer was broken off for it. */
  readonly back: boolean;
  /** Said to a member by its lead: not the person's to take back. */
  readonly lead: boolean;
}

const textOf = (parts: readonly Part[]): string => parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');
const besideOf = (parts: readonly Part[]): readonly Part[] => parts.filter((part) => part.type !== 'text' || part.name !== undefined);
const NO_PARTS: readonly Part[] = [];

interface Told {
  readonly spoken: readonly Spoken[];
  readonly later: readonly LaterView[];
  readonly asked: readonly Asked[];
}

/** Which of those that join the turn were asked for, and as what. */
function askedOf({ spoken, later, asked }: Told): { readonly moved: readonly Asked[]; readonly found: ReadonlyMap<Spoken, Asked> } {
  const waiting = new Set(later.map((one) => one.n));
  // Asked for from those for later, and there no more: it is one that joins now, said after it was asked for.
  const moved = asked.filter((one) => one.n !== undefined && !waiting.has(one.n));
  const left = new Set(moved);
  const found = new Map<Spoken, Asked>();
  for (const one of spoken) {
    if (!one.joins) continue;
    const text = textOf(one.parts);
    const its = [...left].find((was) => was.text === text && was.since <= one.at) ?? asked.find((was) => was.n === undefined && was.key === one.at);
    if (its === undefined) continue;
    left.delete(its);
    found.set(one, its);
  }
  return { moved, found };
}

/** Those still to be kept in mind: whose answer has not come, or that wait for a step now. Of the others nothing is left here, and the same words said again are others. */
export function stillAsked(told: Told): readonly Asked[] {
  const waits = new Set(askedOf(told).found.values());
  return told.asked.filter((one) => !one.over || waits.has(one));
}

export function waitRows({ spoken, later, asked, lines, idle }: { readonly spoken: readonly Spoken[]; readonly later: readonly LaterView[]; readonly asked: readonly Asked[]; readonly lines: readonly Line[]; /** No turn is at work, nor about to end. */ readonly idle: boolean }): readonly WaitRow[] {
  const { moved, found } = askedOf({ spoken, later, asked });
  const joins = spoken.flatMap((one): WaitRow[] => {
    if (!one.joins) return [];
    const text = textOf(one.parts);
    const pressed = found.get(one);
    const was = pressed?.n === undefined ? undefined : pressed;
    // Asked for, it is told again only of a step that cannot be cut short.
    const state = one.waits === undefined || (pressed !== undefined && !(pressed.over && one.waits === 'step')) ? 'joining' : one.waits;
    const lead = one.who === 'lead';
    return [{ key: was?.key ?? one.at, text, parts: besideOf(one.parts), state, at: one.at, now: pressed === undefined && state !== 'joining' && !lead, back: !lead && (pressed === undefined || state === 'step'), lead }];
  });
  // On its way from the one to the other: neither has it for a moment, and it is still here.
  const joined = new Set(found.values());
  const between = moved.flatMap((one): WaitRow[] => {
    if (one.over || joined.has(one)) return [];
    if (spoken.some((its) => its.at >= one.since && textOf(its.parts) === one.text)) return [];
    if (lines.some((line) => line.kind === 'said' && line.who === 'person' && (line.typedAt ?? line.at) >= one.since && (line.text ?? textOf(line.parts ?? NO_PARTS)) === one.text)) return [];
    return [{ key: one.key, text: one.text, parts: one.parts ?? NO_PARTS, state: 'joining', now: false, back: false, lead: false }];
  });
  // An older service still at work says nothing of what goes with them.
  const after = later.map((one): WaitRow => {
    // Its answer came, and it is here: the record could not take it, and it waits as before.
    const pressed = asked.some((its) => its.n === one.n && !its.over);
    return { key: `later-${String(one.n)}`, text: one.text, parts: besideOf(one.parts ?? NO_PARTS), state: pressed ? 'joining' : idle ? 'unsent' : 'after', n: one.n, now: !pressed, back: !pressed, lead: false };
  });
  return [...joins, ...between, ...after];
}

/** What went with the words, but for the pictures: a text, a file or an element of a page, by its name. */
export type Beside = { readonly kind: 'text'; readonly name: string; readonly text: string } | { readonly kind: 'file'; readonly name: string } | { readonly kind: 'element'; readonly element: ElementSent };
export interface PartsShown {
  readonly words: string;
  readonly pictures: readonly FileSent[];
  readonly others: readonly Beside[];
  /** Comments on changes among the words. */
  readonly comments: number;
}

/** A message on one line: the words that were typed, else those they quote; then what goes with them. */
export function partsShown(text: string, parts: readonly Part[]): PartsShown {
  const comments = readComments(text);
  const { quotes, rest } = splitQuotes(comments?.typed ?? text);
  const { elements, pasted, pictures } = sentWith(parts);
  const files = parts.flatMap((part): Beside[] => (part.type === 'file' ? [{ kind: 'file', name: part.name ?? part.path.split(/[\\/]/).at(-1)! }] : []));
  return {
    words: (rest.trim() === '' ? quotes.join(' ') : rest).replace(/\s+/g, ' ').trim(),
    pictures: [...elements.flatMap((one) => (one.picture === undefined ? [] : [{ path: one.picture }])), ...pictures],
    others: [...elements.map((element): Beside => ({ kind: 'element', element })), ...pasted.map((one): Beside => ({ kind: 'text', ...one })), ...files],
    comments: comments?.comments.length ?? 0,
  };
}
