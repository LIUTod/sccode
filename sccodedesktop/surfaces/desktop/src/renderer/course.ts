/**
 * The course of a turn that is over: what it went through before its last words, in chapters. A chapter begins with
 * something the model said and holds the steps that followed; the line that stands for them all has a square for each
 * step, as dark as what it touched: looked at, run, changed; one that failed is said by its colour and its height. Pure.
 */

import type { CallView } from '@sccode/session/transcript';
import { kindOfStep } from '@sccode/session/words';

import { branchOf, type Ended } from './crewview.ts';
import type { EndedNews } from './endednews.ts';
import { stateOf, type StepState } from './stepview.ts';
import { joined, type Thinking } from './stretches.ts';

/** What stands between two things that keep their place: words with the row they were (`body`), what was thought, steps, members given tasks together. */
export type Part<B> =
  /** `on`: it goes on with the words before it (`pieces.ts`). */
  | { readonly kind: 'words'; readonly key: string; readonly text: string; readonly body: B; readonly on?: boolean; readonly at?: string | undefined }
  | { readonly kind: 'thought'; readonly key: string; readonly body: B; readonly thinking: Thinking }
  | { readonly kind: 'steps'; readonly key: string; readonly calls: readonly CallView[]; readonly thoughts: ReadonlyMap<string, Thinking>; readonly news?: ReadonlyMap<string, readonly EndedNews[]> }
  | { readonly kind: 'crew'; readonly key: string; readonly calls: readonly CallView[] }
  /** What ended in the background meanwhile. */
  | { readonly kind: 'news'; readonly key: string; readonly news: readonly EndedNews[] };

export interface Chapter<B> {
  readonly key: string;
  /** What was said at its beginning, in Markdown; empty where the work went on without a word. */
  readonly text: string;
  /** That, and what was thought with no step after it, as rows. */
  readonly rows: readonly B[];
  readonly calls: readonly CallView[];
  /** Of those, the tasks given to members together. */
  readonly crews: readonly (readonly CallView[])[];
  /** What was thought before each step (`stretches.ts`). */
  readonly thoughts: ReadonlyMap<string, Thinking>;
  /** What ended in the background before each step; under `''`, after the last. */
  readonly news: ReadonlyMap<string, readonly EndedNews[]>;
  /** How long its steps took, from its words to the end of the last; undefined where the record does not say. */
  readonly ms?: number;
}

const endOf = ({ began, result }: CallView): number => Date.parse(began ?? '') + (result?.ms ?? 0);

/**
 * From the first of what is known to have a time to the end of the last step; undefined where the record says none.
 * `until`: when what comes after it was there. What a step took holds its wait for the person's yes, which came before it began.
 */
export function tookIn(parts: readonly Part<unknown>[], until?: string): number | undefined {
  const calls = parts.flatMap((part) => ('calls' in part ? part.calls : []));
  const begins = parts.flatMap((part) => (part.kind === 'words' ? [part.at] : 'calls' in part ? [part.calls[0]?.began] : [])).find((at) => at !== undefined);
  const ms = Math.min(Math.max(...calls.map(endOf)), until === undefined ? Infinity : Date.parse(until)) - Date.parse(begins ?? '');
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

export function chaptersOf<B>(parts: readonly Part<B>[], until?: string): Chapter<B>[] {
  interface Open {
    readonly key: string;
    text: string;
    readonly rows: B[];
    readonly calls: CallView[];
    readonly crews: (readonly CallView[])[];
    readonly thoughts: Map<string, Thinking>;
    readonly news: Map<string, readonly EndedNews[]>;
    readonly at?: string | undefined;
  }
  const open: Open[] = [];
  /** Thought with nothing after it yet: it is of what comes next, a row before words, or of the step it led to. */
  let ahead: { readonly key: string; readonly rows: B[]; thinking: Thinking } | undefined;
  const begin = (key: string, at?: string): Open => {
    const next: Open = { key: ahead?.key ?? key, text: '', rows: ahead?.rows ?? [], calls: [], crews: [], thoughts: new Map(), news: new Map(), at };
    ahead = undefined;
    open.push(next);
    return next;
  };
  for (const part of parts) {
    if (part.kind === 'thought') {
      ahead = ahead === undefined ? { key: part.key, rows: [part.body], thinking: part.thinking } : { ...ahead, rows: [...ahead.rows, part.body], thinking: joined(ahead.thinking, part.thinking) };
      continue;
    }
    const last = open.at(-1);
    if (part.kind === 'news') {
      const its = last ?? begin(part.key);
      its.news.set('', [...(its.news.get('') ?? []), ...part.news]);
      continue;
    }
    if (part.kind === 'words') {
      const its = part.on === true && last !== undefined ? last : begin(part.key, part.at);
      its.text += part.text;
      its.rows.push(part.body);
      continue;
    }
    const thinking = ahead;
    ahead = undefined;
    const its = last ?? begin(thinking?.key ?? part.key);
    /** With steps before it, what was thought after those led to the first of these. */
    const led = [its.thoughts.get(''), thinking?.thinking].filter((one) => one !== undefined);
    its.thoughts.delete('');
    its.calls.push(...part.calls);
    if (part.kind === 'crew') its.crews.push(part.calls);
    else {
      for (const [before, one] of part.thoughts) its.thoughts.set(before, one);
      for (const [before, some] of part.news ?? []) its.news.set(before, some);
    }
    const [first] = part.calls;
    if (first === undefined) continue;
    const told = its.news.get('');
    its.news.delete('');
    if (told !== undefined) its.news.set(first.id, told);
    const own = its.thoughts.get(first.id);
    const all = [...led, ...(own === undefined ? [] : [own])];
    if (all.length > 0) its.thoughts.set(first.id, all.reduce((before, one) => joined(before, one)));
  }
  // Thought last, for the words the line stands over: after the last steps, where there are some.
  const its = open.at(-1);
  if (ahead !== undefined && its !== undefined && its.calls.length > 0) its.thoughts.set('', joined(its.thoughts.get(''), ahead.thinking));
  else if (ahead !== undefined) begin(ahead.key);
  return open.map(({ at, ...its }, n) => {
    const ms = tookIn([...(at === undefined ? [] : [{ kind: 'words', key: '', text: '', body: undefined, at } as const]), { kind: 'steps', key: '', calls: its.calls, thoughts: its.thoughts }], open.slice(n + 1).find((one) => one.at !== undefined)?.at ?? until);
    return { ...its, ...(ms === undefined ? {} : { ms }) };
  });
}

/** Steps of a chapter as they are drawn when it is open: members given tasks together are one tree (`crewtree.tsx`), the steps between them a row each. */
export interface Stretch extends Pick<Chapter<unknown>, 'calls' | 'thoughts' | 'news'> {
  readonly crew: boolean;
}
const NOTHING: ReadonlyMap<string, never> = new Map<string, never>();
export function stretchesOf({ calls, crews, thoughts, news = NOTHING }: Pick<Chapter<unknown>, 'calls' | 'crews' | 'thoughts'> & Partial<Pick<Chapter<unknown>, 'news'>>): readonly Stretch[] {
  if (crews.length === 0) return calls.length + news.size === 0 ? [] : [{ calls, thoughts, news, crew: false }];
  const found: Stretch[] = [];
  let run: CallView[] = [];
  let its = new Map<string, Thinking>();
  let told = new Map<string, readonly EndedNews[]>();
  const end = (): void => {
    if (run.length + its.size + told.size > 0) found.push({ calls: run, thoughts: its, news: told, crew: false });
    run = [];
    its = new Map();
    told = new Map();
  };
  for (let at = 0; at < calls.length; at += 1) {
    const call = calls[at]!;
    const crew = crews.find(([first]) => first === call);
    const thinking = thoughts.get(call.id);
    if (thinking !== undefined) its.set(crew === undefined ? call.id : '', thinking);
    const before = news.get(call.id);
    if (before !== undefined) told.set(crew === undefined ? call.id : '', before);
    if (crew === undefined) {
      run.push(call);
      continue;
    }
    end();
    found.push({ calls: crew, thoughts: NOTHING, news: NOTHING, crew: true });
    at += crew.length - 1;
  }
  const last = thoughts.get('');
  if (last !== undefined) its.set('', last);
  const after = news.get('');
  if (after !== undefined) told.set('', after);
  end();
  return found;
}

const NONE_ENDED: Ended = new Map();
/** How a step of a turn that is over ended: one that gave a task, as its member did by what it came back with, or, not waited for, as it did since (`ended`). */
function endOfStep(call: CallView, ended: Ended): StepState {
  if (call.tool !== 'member') return stateOf(call, false);
  const state = ended.get(call.id) ?? branchOf(call, undefined, false, false).state;
  return state === 'given' ? 'done' : state === 'budget' ? 'stopped' : state === 'line' ? 'waiting' : state;
}
/** How many of these steps failed, or members did not do what they were given. */
export const failedIn = (calls: readonly CallView[], ended: Ended = NONE_ENDED): number => calls.filter((call) => endOfStep(call, ended) === 'failed').length;

/** What a step touched: `not` was not done, by the person's no or because the turn was over. The later ones stand out more. */
export const TONES = ['not', 'saw', 'ran', 'did', 'bad'] as const;
export type Tone = (typeof TONES)[number];

export const LOOKS: ReadonlySet<string> = new Set(['read', 'recall', 'fetch', 'search', 'watch', 'ask']);
const CHANGES: ReadonlySet<string> = new Set(['write', 'edit']);

export function toneOf(call: CallView, ended: Ended = NONE_ENDED): Tone {
  const state = endOfStep(call, ended);
  if (state === 'failed') return 'bad';
  if (state !== 'done') return 'not';
  // A script is as much as the most of what it called.
  const changes = (one: CallView): boolean => (CHANGES.has(kindOfStep(one)) && one.result?.ok === true) || one.nested.some(changes);
  return changes(call) ? 'did' : LOOKS.has(kindOfStep(call)) ? 'saw' : 'ran';
}

/** One square: a step, or, of very many, a few that follow one another. */
export interface Square {
  /** The chapter of the step it is gone to by, by its place. */
  readonly chapter: number;
  readonly calls: readonly CallView[];
  readonly tone: Tone;
  /** The step it is gone to by: the one that gives it its tone. */
  readonly call: CallView;
}
/** As many squares as fill four lines at the width of the words; of more steps each stands for several. */
export const SQUARES = 160;

/** The squares in the order of the steps, those of a chapter together; where each stands for several steps, all in one row. */
export function squaresOf(chapters: readonly Pick<Chapter<unknown>, 'calls'>[], most = SQUARES, ended: Ended = NONE_ENDED): readonly (readonly Square[])[] {
  const all = chapters.flatMap(({ calls }, chapter) => calls.map((call) => ({ call, chapter, tone: toneOf(call, ended) })));
  if (all.length <= most) return chapters.map((_, n) => all.filter(({ chapter }) => chapter === n).map((one) => ({ ...one, calls: [one.call] })));
  const each = Math.ceil(all.length / most);
  return [
    Array.from({ length: Math.ceil(all.length / each) }, (_, n): Square => {
      const its = all.slice(n * each, (n + 1) * each);
      const tone = TONES.findLast((one) => its.some((step) => step.tone === one))!;
      return { ...its.find((step) => step.tone === tone)!, calls: its.map(({ call }) => call) };
    }),
  ];
}

export const failuresOf = (chapters: readonly Pick<Chapter<unknown>, 'calls'>[], ended: Ended = NONE_ENDED): number => chapters.reduce((sum, { calls }) => sum + failedIn(calls, ended), 0);

/** What of a list of rows makes one line: `line` stands for the rows of `parts`, any other row keeps its place. */
export type Folded<R, B> = { readonly row: R } | { readonly line: readonly Part<B>[]; readonly rows: readonly R[]; readonly from: number };

/**
 * Where a turn's last words begin among its rows; what was said before that was said on the way. They are all the model
 * said since it last did something: a summary that came with a note it kept, or with the to-do list marked done, is of
 * them. `more`: words still come out after these rows, and are the last. -1: it said nothing.
 */
export function lastWords(rows: readonly { readonly part?: Part<unknown> | undefined }[], more = false): number {
  let last = more ? rows.length : rows.findLastIndex((row) => row.part?.kind === 'words');
  for (let at = last - 1; at >= 0; at -= 1) {
    const part = rows[at]!.part;
    if (part === undefined || part.kind === 'news' || ('calls' in part && !part.calls.every(({ tool }) => tool === 'remember'))) break;
    if (part.kind === 'words') last = at;
  }
  return last;
}

/**
 * The rows of a turn that is over, with what led to its last words (`lastWords`) folded: between two rows that keep their place (words
 * the person added, a question, a command of the person's) all of it is one line. `beside` rows (what is
 * noted of a step, members that go on) stand under that line. Fewer than two steps say more as they are, with all that
 * was thought around them where nothing was said between. Nothing is folded after the last words, nor in a turn in which
 * the model said none.
 */
export function folded<R extends { readonly part?: Part<B> | undefined }, B>(rows: readonly R[], beside: (row: R) => boolean): readonly Folded<R, B>[] {
  const last = lastWords(rows);
  const found: Folded<R, B>[] = [];
  let run: R[] = [];
  let from = 0;
  const close = (): void => {
    const its = run.filter((row) => row.part !== undefined);
    const steps = its.reduce((sum, { part }) => sum + ('calls' in part! ? part.calls.length : 0), 0);
    if (steps < 2 && (its.length < 2 || its.some(({ part }) => part!.kind === 'words'))) found.push(...run.map((row) => ({ row })));
    else {
      found.push({ line: its.map((row) => row.part!), rows: its, from });
      found.push(...run.filter((row) => row.part === undefined).map((row) => ({ row })));
    }
    run = [];
  };
  for (const [at, row] of rows.entries()) {
    if (at < last && (row.part !== undefined || (run.length > 0 && beside(row)))) {
      if (run.length === 0) from = at;
      run.push(row);
      continue;
    }
    close();
    found.push({ row });
  }
  close();
  return found;
}
