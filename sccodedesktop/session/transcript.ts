/**
 * How a session's record reads to a person: turn by turn, the words said, the work between them gathered into
 * segments (each call with its decision and result, a script's own calls under the call they came from), handoffs
 * undos and files put back where they happened. Every face shows this; it is derived from the record alone, so it is the same in
 * every face and after every restart.
 *
 * The turns shown are those the conversation stands on (the branch the model sees); turns undone are left out of it
 * and counted where the undo happened.
 */

import { mends, tokensOf, type Change, type FailureKind, type Line, type Part, type ShownPage, type TurnBy, type TurnLeft, type TurnReason, type UndoFact, type Who } from '@sccode/home/format';

import { isCutWords } from '@sccode/kernel';

import { forSmaller, handoffRequest } from './handoff.ts';
import { backFrom, restoresOn, together } from './undo.ts';

export { tokensOf };

export interface CallView {
  readonly id: string;
  readonly tool: string;
  readonly args: unknown;
  readonly argsText?: string;
  /** When it began: once the lock let it through, so the wait for the person's yes is not counted as work. */
  readonly began?: string;
  readonly gate?: { readonly allow: boolean; readonly by: string; readonly rule?: string; readonly note?: string; readonly words?: string; readonly kept?: 'session' | 'always'; readonly about?: string };
  readonly result?: {
    readonly ok: boolean;
    readonly text?: string;
    readonly parts?: readonly Part[];
    readonly file?: string;
    readonly ms?: number;
    readonly stopped?: boolean;
    readonly lost?: boolean;
    readonly changed?: readonly Change[];
    /** The member's session a task was given to. */
    readonly session?: string;
    /** The page of the browser it showed to the person. */
    readonly shown?: ShownPage;
  };
  /** Calls a script made through `sccode` from inside this one. */
  readonly nested: readonly CallView[];
}

export type Item =
  | { readonly kind: 'words'; readonly who: Who; readonly parts: readonly Part[]; readonly at?: string; readonly typedAt?: string; readonly stopped?: boolean; /** Broken off for what the person said, which follows. */ readonly heard?: true; /** How long the model thought before saying it, in ms. */ readonly thinkMs?: number; /** Of a handoff being written. */ readonly handoff?: true; readonly line: number }
  | { readonly kind: 'work'; readonly calls: readonly CallView[]; readonly line: number }
  /**
   * Working memory set aside. `why`: it was nearly full, the person asked, or the model chose to (its own hand). The
   * program's request and the model's handoff written for it are folded into this item; the note is the handoff.
   */
  | { readonly kind: 'handoff'; readonly note: string; readonly by: 'agent' | 'app'; readonly why: 'full' | 'asked' | 'own'; readonly line: number }
  /** It was nearly full, or the person asked (`asked`), and nothing was set aside: the model wrote no handoff, or could not be asked for one (`failure`). The work went on; nearly full, it is asked for again. */
  | { readonly kind: 'crowded'; readonly failure?: FailureKind; readonly asked?: true; readonly line: number };

/** How a question ends that was not answered: refused or lost on the way. */
export const UNANSWERED: ReadonlySet<string | undefined> = new Set(['full', 'refused', 'unavailable', 'other']);

/** The program's request for a handoff, and why it asked; undefined for anything else. */
function requestOf(item: Item | undefined): 'full' | 'asked' | undefined {
  if (item?.kind !== 'words' || item.who !== 'app') return undefined;
  return handoffRequest(item.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));
}

/**
 * Where in these items the program asked for the handoff that the words at `at` are (a piece of) the answer to: the
 * answer may have been cut off and gone on from. Undefined for words that are none.
 */
export function handoffFrom(items: readonly Item[], at: number): number | undefined {
  for (let i = at; i >= 0; i -= 1) {
    const item = items[i]!;
    if (requestOf(item) !== undefined) return i;
    if (item.kind !== 'words' || (item.handoff !== true && item.who !== 'agent' && !(item.who === 'app' && isCutWords(item.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''))))) return undefined;
  }
  return undefined;
}

export interface TurnView {
  readonly n: number;
  readonly after: number;
  readonly by: TurnBy;
  readonly state: TurnReason | 'running';
  readonly error?: string;
  /** Failed because the model could not answer: why. */
  readonly failure?: FailureKind;
  /** Who ended it, when it was stopped: the person, or sccode as it closed. */
  readonly endedBy?: 'person' | 'app';
  /** When the model service said it can be asked again, where that is not soon. */
  readonly until?: string;
  /** Since when the model service could not be reached, where it was waited for. */
  readonly since?: string;
  /** The failed turn this one asked again. */
  readonly again?: number;
  /** The turn cut off that this one goes on with. */
  readonly continues?: number;
  readonly started: string;
  /** When it was over; cut off by a crash, when it was last at work. */
  readonly ended?: string;
  /** Done, and its last answer was no end: what it left undone. `empty`: there is no answer to read. */
  readonly left?: TurnLeft;
  readonly items: readonly Item[];
  /** Calls the model made (not counting a script's own). */
  readonly steps: number;
  readonly tokens: number;
  /** So many of them the model service had read before, and kept: what was sent again with each question. */
  readonly cached?: number;
  /** Files the hands changed in this turn. */
  readonly changed: readonly string[];
}

export interface Transcript {
  readonly turns: readonly TurnView[];
  /** The turn the conversation stands at. */
  readonly current: number;
  /**
   * Undos, by the turn shown just before them: where the person went back, and the turns that left out. `from`:
   * where the conversation stood; `returned`: turns it brought back (an undo undone). `kept`: files left as they were.
   */
  readonly undos: readonly { readonly afterTurn: number; readonly from: number; readonly to: number; readonly left: readonly number[]; readonly returned: readonly number[]; readonly restored: readonly string[]; readonly kept: NonNullable<UndoFact['kept']>; readonly line: number }[];
  /**
   * Files the person put back between two turns, or in part (`takeback.ts`), by the turn shown just before them: what
   * it came to, and the lines it is written on. Put back and then again as they were: none.
   */
  readonly restores: readonly { readonly afterTurn: number; readonly files: ReturnType<typeof together>; readonly lines: readonly number[]; readonly line: number }[];
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export const partsOf = (line: { readonly text?: string; readonly parts?: readonly Part[] }): Part[] => (line.parts !== undefined ? [...line.parts] : line.text !== undefined ? [{ type: 'text', text: line.text }] : []);

/** An answer as it reads: what its service gave as several messages is so many paragraphs. */
function asRead(parts: Part[]): Part[] {
  const texts = parts.flatMap((part) => (part.type === 'text' && part.text.trim() !== '' ? [part.text] : []));
  if (texts.length < 2) return parts;
  const first = parts.findIndex((part) => part.type === 'text');
  return parts.flatMap((part, at): Part[] => (part.type !== 'text' ? [part] : at === first ? [{ type: 'text', text: texts.join('\n\n') }] : []));
}

/** The turns from `n` back to the start, along `after`, oldest first. */
const chainOf = (after: ReadonlyMap<number, number>, n: number): number[] => [...backFrom(after, n)].reverse();

/**
 * `standsAt`: the turn to read the conversation as standing at, instead of where the record stands now: a fork's
 * parent is shown up to the turn the fork was made from.
 */
export function transcript(lines: readonly Line[], standsAt?: number): Transcript {
  const after = new Map<number, number>();
  let current = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') {
      after.set(line.n, line.after);
      current = line.n;
    } else if (line.kind === 'undo') current = line.to;
  }

  const turns = new Map<number, Mutable<TurnView> & { items: Item[]; changed: string[] }>();
  const calls = new Map<string, Mutable<CallView> & { nested: CallView[] }>();
  let open: (Mutable<TurnView> & { items: Item[]; changed: string[] }) | undefined;
  let work: { kind: 'work'; calls: CallView[]; line: number } | undefined;
  /** How long the model thought for the answer that comes next. */
  let thinkMs: number | undefined;
  /** The model's last answer made no call. */
  let over = false;
  /** It has said something since the last step of the turn. */
  let answered = false;
  /** When the record last moved by work, not by being mended. */
  let seen = '';
  const undos: Mutable<Transcript['undos'][number]>[] = [];
  /** Where the conversation stood at each point of the record, as it is read. */
  let standing = 0;
  /** The handoff last asked for within the work, by the program itself or for the person (`asked`), until it stands or the work goes on without it. */
  let wanted: { readonly line: number; readonly asked?: true; readonly failure?: FailureKind } | undefined;
  /** A handoff that was asked for and did not come to be is no part of what was said. */
  const letGo = (): void => {
    while (open?.items.at(-1)?.kind === 'words' && (open.items.at(-1) as Extract<Item, { kind: 'words' }>).handoff === true) open.items.pop();
  };

  for (const line of lines) {
    if (!mends(line)) seen = line.at;
    switch (line.kind) {
      case 'turn-start':
        wanted = undefined;
        standing = line.n;
        open = { n: line.n, after: line.after, by: line.by, state: 'running', ...(line.again === undefined ? {} : { again: line.again }), ...(line.continues === undefined ? {} : { continues: line.continues }), started: line.at, items: [], steps: 0, tokens: 0, changed: [] };
        turns.set(line.n, open);
        work = undefined;
        [over, answered] = [false, false];
        break;
      case 'turn-end':
        letGo();
        if (open !== undefined) {
          open.state = line.reason;
          // A record from before says nothing of it: that there was no answer is seen all the same.
          const left = line.left ?? (line.reason === 'done' && over && !answered ? 'empty' : undefined);
          if (left !== undefined) open.left = left;
          open.ended = seen;
          if (line.error !== undefined) open.error = line.error;
          if (line.failure !== undefined) open.failure = line.failure;
          if (line.by !== undefined) open.endedBy = line.by;
          if (line.until !== undefined) open.until = line.until;
          if (line.since !== undefined) open.since = line.since;
        }
        open = undefined;
        work = undefined;
        break;
      case 'said':
        if (open === undefined) break;
        if (line.handoff !== true) letGo();
        else if (line.who === 'app' && !forSmaller(line.text ?? '')) {
          const why = handoffRequest(line.text ?? '');
          if (why !== undefined) wanted ??= { line: line.line, ...(why === 'asked' ? { asked: true as const } : {}) };
        }
        open.items.push({ kind: 'words', who: line.who, parts: line.who === 'agent' ? asRead(partsOf(line)) : partsOf(line), at: line.at, line: line.line, ...(line.typedAt === undefined ? {} : { typedAt: line.typedAt }), ...(line.stopped === true ? { stopped: true } : {}), ...(line.heard === true ? { heard: true } : {}), ...(line.who !== 'agent' || thinkMs === undefined ? {} : { thinkMs }), ...(line.handoff === true ? { handoff: true } : {}) });
        if (line.who === 'agent') thinkMs = undefined;
        if (line.who === 'agent' && line.handoff !== true && partsOf(line).some((part) => part.type === 'text' && part.text.trim() !== '')) answered = true;
        work = undefined;
        break;
      case 'call': {
        const view: Mutable<CallView> & { nested: CallView[] } = { id: line.id, tool: line.tool, args: line.args, ...(line.argsText === undefined ? {} : { argsText: line.argsText }), began: line.at, nested: [] };
        calls.set(line.id, view);
        if (line.parent !== undefined) {
          calls.get(line.parent)?.nested.push(view);
          break;
        }
        if (open === undefined) break;
        open.steps += 1;
        answered = false;
        if (work === undefined) {
          letGo();
          work = { kind: 'work', calls: [], line: line.line };
          open.items.push(work);
        }
        work.calls.push(view);
        break;
      }
      case 'gate': {
        const view = calls.get(line.call);
        if (view === undefined) break;
        view.began = line.at;
        view.gate = { allow: line.allow, by: line.by, ...(line.rule === undefined ? {} : { rule: line.rule }), ...(line.note === undefined ? {} : { note: line.note }), ...(line.words === undefined ? {} : { words: line.words }), ...(line.kept === undefined ? {} : { kept: line.kept }), ...(line.about === undefined ? {} : { about: line.about }) };
        break;
      }
      case 'result': {
        const view = calls.get(line.call);
        if (view === undefined) break;
        view.result = {
          ok: line.ok,
          ...(line.text === undefined ? {} : { text: line.text }),
          ...(line.parts === undefined ? {} : { parts: line.parts }),
          ...(line.file === undefined ? {} : { file: line.file }),
          ...(line.ms === undefined ? {} : { ms: line.ms }),
          ...(line.stopped === undefined ? {} : { stopped: true }),
          ...(line.lost === true ? { lost: true } : {}),
          ...(line.changed === undefined ? {} : { changed: line.changed }),
          ...(line.session === undefined ? {} : { session: line.session }),
          ...(line.shown === undefined ? {} : { shown: line.shown }),
        };
        const its = open ?? turns.get(standing);
        if (its !== undefined) for (const change of line.changed ?? []) if (!its.changed.includes(change.path)) its.changed.push(change.path);
        break;
      }
      case 'model':
        thinkMs = line.thinkMs;
        over = line.finish === 'end';
        // Of a handoff that failed, what was said stays until it is known whether another asking brings it.
        if (UNANSWERED.has(line.finish) && line.handoff !== true) letGo();
        if (wanted !== undefined && line.handoff === true) wanted = { line: wanted.line, ...(wanted.asked === undefined ? {} : { asked: true as const }), ...(line.failure === undefined ? {} : { failure: line.failure }) };
        else if (wanted !== undefined && !UNANSWERED.has(line.finish)) {
          // The next question of the work itself: there was no handoff before it.
          letGo();
          open?.items.push({ kind: 'crowded', ...wanted });
          [wanted, work] = [undefined, undefined];
        }
        if (open !== undefined) {
          open.tokens += tokensOf(line);
          open.cached = (open.cached ?? 0) + (line.cacheRead ?? 0);
        }
        break;
      case 'forgot': {
        wanted = undefined;
        if (open === undefined) break;
        // The request, and the model's handoff after it when it wrote one, read as the handoff itself.
        const items = open.items;
        const asked = handoffFrom(items, items.length - 1);
        const why = asked === undefined ? 'own' : requestOf(items[asked])!;
        // And the askings before it, which came to nothing.
        if (asked !== undefined) items.splice(items.findLastIndex((item, i) => i < asked && (item.kind !== 'words' || item.handoff !== true)) + 1);
        items.push({ kind: 'handoff', note: line.note, by: line.by, why, line: line.line });
        work = undefined;
        break;
      }
      case 'undo': {
        // The turns it left out: on the branch it stood on, after the turn it went back to.
        const there = chainOf(after, line.to);
        const here = chainOf(after, standing);
        const [was, left] = [new Set(there), new Set(here)];
        undos.push({ afterTurn: 0, from: standing, to: line.to, left: here.filter((n) => !was.has(n)), returned: there.filter((n) => !left.has(n)), restored: line.restored ?? [], kept: line.kept ?? [], line: line.line });
        standing = line.to;
        break;
      }
      default:
        break;
    }
  }

  // The branch the conversation stands on; each undo is placed after the last turn shown before it was written.
  if (standsAt !== undefined) current = standsAt;
  const shown = chainOf(after, current);
  const startLine = new Map<number, number>();
  for (const line of lines) if (line.kind === 'turn-start') startLine.set(line.n, line.line);
  const before = (line: number): number => shown.findLast((n) => (startLine.get(n) ?? Infinity) < line) ?? 0;
  for (const undo of undos) undo.afterTurn = before(undo.line);
  // Those made one after another, with no turn or undo between them, are one.
  const breaks = lines.flatMap((line) => (line.kind === 'turn-start' || line.kind === 'undo' ? [line.line] : []));
  const runs = new Map<number, ReturnType<typeof restoresOn>>();
  for (const restore of restoresOn(lines, current)) {
    const since = breaks.findLast((line) => line < restore.line) ?? 0;
    runs.set(since, [...(runs.get(since) ?? []), restore]);
  }
  const restores = [...runs.values()].flatMap((run) => {
    const files = together(run);
    return files.length === 0 ? [] : [{ afterTurn: before(run[0]!.line), files, lines: run.map((restore) => restore.line), line: run.at(-1)!.line }];
  });
  return { turns: shown.map((n) => turns.get(n)!).filter((turn) => turn !== undefined), current, undos, restores };
}
