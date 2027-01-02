/**
 * The steps of a turn in the stretches they are drawn in. The model thinks before each step, and most of those
 * thoughts come with no words: they are of the work, and stand in its stretch before the step they led to, so work
 * that goes on without a word is one line, however many steps it takes. Thoughts with nothing shown between them are one. Words, a question to the person, members given
 * tasks together, and anything the window says in between end a stretch. Pure.
 */

import { handoffFrom, type CallView, type Item, type TurnView } from '@sccode/session/transcript';

import { crewsIn } from './crewview.ts';
import { endedIn, type EndedNews } from './endednews.ts';

export interface Thinking {
  readonly key: string;
  readonly text: string;
  readonly ms?: number;
}

/** The two as one: its words after those before it, for as long as both took. */
export const joined = (before: Thinking | undefined, more: Thinking): Thinking => {
  if (before === undefined) return more;
  const ms = before.ms === undefined && more.ms === undefined ? undefined : (before.ms ?? 0) + (more.ms ?? 0);
  return { key: before.key, text: `${before.text}\n\n${more.text}`, ...(ms === undefined ? {} : { ms }) };
};

export type Piece =
  /** `thoughts`: by the call each came before; under `''`, what no step has followed yet. */
  | { readonly kind: 'steps'; readonly key: string; readonly calls: readonly CallView[]; readonly thoughts: ReadonlyMap<string, Thinking> }
  | { readonly kind: 'crew'; readonly key: string; readonly calls: readonly CallView[] }
  /** The questions asked one after another: they were on one card. */
  | { readonly kind: 'ask'; readonly key: string; readonly calls: readonly CallView[] }
  | { readonly kind: 'thought'; readonly key: string; readonly thinking: Thinking };

export interface Run {
  /** The last of the turn's items in it. */
  readonly to: number;
  readonly pieces: readonly Piece[];
}

type Words = Extract<Item, { kind: 'words' }>;

const thinkingIn = ({ parts }: Words): string => parts.flatMap((part) => (part.type === 'think' ? [part.text] : [])).join('\n').trim();
/** What was thought, of words that are nothing else; undefined for any other item. */
function thoughtIn(item: Item): string | undefined {
  if (item.kind !== 'words' || item.who !== 'agent' || item.parts.length === 0) return undefined;
  if (item.parts.some((part) => part.type !== 'think' && !(part.type === 'text' && part.text.trim() === ''))) return undefined;
  return thinkingIn(item);
}

/** The to-do list is kept in view over the input (`todo.tsx`), not told step by step: only one that could not be kept is. */
const untold = ({ tool, result }: CallView): boolean => tool === 'todo' && result?.ok !== false;
/** So many steps of a turn are told: what is said of them in numbers is what can be counted in it. */
export const stepsTold = ({ steps, items }: Pick<TurnView, 'steps' | 'items'>): number => steps - items.reduce((sum, item) => sum + (item.kind === 'work' ? item.calls.filter(untold).length : 0), 0);

/** All the work of a turn, whatever was said, asked or noted between its steps: what the turn's one line tells (`turnline.tsx`). */
export interface Work {
  /** Its steps in order. Questions, and members given tasks, have rows of their own. */
  readonly calls: readonly CallView[];
  /** What was thought, by the call each came before; under `''`, what no step has followed. */
  readonly thoughts: ReadonlyMap<string, Thinking>;
  /** What ended in the background since it began, by the call it was told before; under `''`, after the last. */
  readonly news: ReadonlyMap<string, readonly EndedNews[]>;
}
export const NO_WORK: Work = { calls: [], thoughts: new Map(), news: new Map() };

/** What the program's words at `at` say ended in the background. `first`: nothing of the model's is before them, so they stand over the line of the turn. */
export function newsAt(items: readonly Item[], at: number): { readonly ended: EndedNews | 'quiet'; readonly first: boolean } | undefined {
  const item = items[at]!;
  if (item.kind !== 'words' || item.who !== 'app') return undefined;
  const ended = endedIn(item.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''), item.line);
  return ended === undefined ? undefined : { ended, first: items.slice(0, at).every((one) => one.kind === 'words' && one.who !== 'agent') };
}

/** What ended in the background began this turn: it goes on with the one before. */
export const wokenBy = ({ by, items }: Pick<TurnView, 'by' | 'items'>): boolean => by === 'app' && items.length > 0 && typeof newsAt(items, 0)?.ended === 'object';

export function workOf(items: readonly Item[], keys: readonly string[]): Work {
  const calls: CallView[] = [];
  const thoughts = new Map<string, Thinking>();
  const news = new Map<string, readonly EndedNews[]>();
  let waiting: Thinking | undefined;
  let told: EndedNews[] = [];
  for (const [at, item] of items.entries()) {
    const its = newsAt(items, at);
    if (its?.first === false && its.ended !== 'quiet') told.push(its.ended);
    if (item.kind === 'words') {
      // A handoff being written is set in place once it is whole: neither it nor what was thought for it is the turn's work.
      const text = item.who === 'agent' && handoffFrom(items, at) === undefined ? thinkingIn(item) : '';
      if (text !== '') waiting = joined(waiting, { key: keys[at]!, text, ...(item.thinkMs === undefined ? {} : { ms: item.thinkMs }) });
    }
    if (item.kind !== 'work') continue;
    const given = new Set([...crewsIn(item.calls).values()].flat());
    for (const call of item.calls) {
      if (given.has(call) || call.tool === 'ask' || untold(call)) continue;
      if (waiting !== undefined) thoughts.set(call.id, waiting);
      waiting = undefined;
      if (told.length > 0) news.set(call.id, told);
      told = [];
      calls.push(call);
    }
  }
  if (waiting !== undefined) thoughts.set('', waiting);
  if (told.length > 0) news.set('', told);
  return calls.length + thoughts.size + news.size === 0 ? NO_WORK : { calls, thoughts, news };
}

function piecesOf(items: readonly Item[], keys: readonly string[], live: boolean): Piece[] {
  const pieces: Piece[] = [];
  let calls: CallView[] = [];
  let thoughts = new Map<string, Thinking>();
  let waiting: Thinking | undefined;
  let key = '';
  const flush = (): void => {
    if (calls.length > 0) {
      if (waiting !== undefined) thoughts.set('', waiting);
      pieces.push({ kind: 'steps', key, calls, thoughts });
    } else if (waiting !== undefined) pieces.push({ kind: 'thought', key: waiting.key, thinking: waiting });
    calls = [];
    thoughts = new Map();
    waiting = undefined;
  };
  for (const [at, item] of items.entries()) {
    if (item.kind !== 'work') {
      const text = thoughtIn(item) ?? '';
      const { thinkMs } = item as Words;
      if (text !== '') waiting = joined(waiting, { key: keys[at]!, text, ...(thinkMs === undefined ? {} : { ms: thinkMs }) });
      continue;
    }
    const crews = crewsIn(item.calls);
    let drawn = 0;
    for (const [n, call] of item.calls.entries()) {
      if (drawn > 0) {
        drawn -= 1;
        continue;
      }
      const crew = crews.get(call);
      if (crew !== undefined) {
        flush();
        pieces.push({ kind: 'crew', key: `${keys[at]!}:${call.id}`, calls: crew });
        drawn = crew.length - 1;
      } else if (call.tool === 'ask') {
        const others = item.calls.slice(n);
        const end = others.findIndex((one) => one.tool !== 'ask');
        const asked = end === -1 ? others : others.slice(0, end);
        // Not answered yet: they are in the input, the turn's line says so (`turnline.tsx`), and the steps around them are one stretch.
        if (live && asked.every((one) => one.result === undefined)) {
          drawn = asked.length - 1;
          continue;
        }
        flush();
        pieces.push({ kind: 'ask', key: `${keys[at]!}:${call.id}`, calls: asked });
        drawn = asked.length - 1;
      } else if (!untold(call)) {
        if (calls.length === 0) key = waiting?.key ?? (n === 0 ? keys[at]! : `${keys[at]!}.${call.id}`);
        if (waiting !== undefined) thoughts.set(call.id, waiting);
        waiting = undefined;
        calls.push(call);
      }
    }
  }
  flush();
  return pieces;
}

/** The pieces last made of a run, by its first item: the same objects while nothing in it changed, so what is drawn of them stays. */
const made = new WeakMap<Item, { readonly items: readonly Item[]; readonly live: boolean; readonly pieces: readonly Piece[] }>();

/**
 * The run of work that begins at `from`, if one does. `parted`: whether something the window says stands between two of
 * the record's lines. `live`: the turn is under way, and a thought at its end is followed by a step in a moment.
 */
export function runAt(items: readonly Item[], keys: readonly string[], from: number, parted: (after: number, before: number) => boolean, live: boolean): Run | undefined {
  let to = -1;
  let at = from;
  for (; at < items.length; at += 1) {
    const item = items[at]!;
    if (at > from && parted(items[at - 1]!.line, item.line)) break;
    if (item.kind === 'work') to = at;
    else if (thoughtIn(item) === undefined) break;
  }
  if (to < 0) return undefined;
  if (live && at === items.length) to = at - 1;
  const its = items.slice(from, to + 1);
  const had = made.get(items[from]!);
  if (had !== undefined && had.live === live && had.items.length === its.length && had.items.every((item, n) => item === its[n])) return { to, pieces: had.pieces };
  const pieces = piecesOf(its, keys.slice(from, to + 1), live);
  made.set(items[from]!, { items: its, live, pieces });
  return { to, pieces };
}
