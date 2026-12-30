/**
 * What the model sees, rebuilt from the record. The kernel keeps no memory
 * of its own: before every question to the model, the context is rebuilt from here.
 *
 * Total: a damaged record still gives a valid context (every call followed by a result), with what was wrong listed
 * in `problems`.
 */

import type { Part, ShownFact, ShownPart, ToolDeclaration, Who } from './facts.ts';
import type { Line, Read } from './lines.ts';

export interface Source {
  readonly session: string;
  readonly line: number;
}

export interface ContextCall {
  readonly id: string;
  readonly tool: string;
  readonly args: unknown;
  /** The arguments as written, when they could not be parsed. */
  readonly argsText?: string;
  /** The id its service gave it, sent back with it. */
  readonly given?: string;
}

export type Message =
  | { readonly role: 'user'; readonly who: Exclude<Who, 'agent'>; readonly parts: readonly Part[]; readonly source: Source }
  | { readonly role: 'assistant'; readonly parts: readonly Part[]; readonly calls: readonly ContextCall[]; readonly source: Source }
  | { readonly role: 'tool'; readonly call: string; readonly ok: boolean; readonly parts: readonly Part[]; readonly source: Source };

/** What the model has been told before the conversation and since, part by part, as it knows them by now. */
export interface Told {
  /** What the system text begins with, before its first part. */
  readonly begins: string;
  readonly parts: readonly (Omit<ShownPart, 'chars' | 'gone'> & { readonly at: string })[];
  /** The line that says so last. */
  readonly source: Source;
}

/** How hard a model (`asked`) was asked to think from its answer at `from` in `messages` on, until the next of these that is its own. */
export interface Thought {
  readonly by?: string;
  /** Not there where nothing was said of it. */
  readonly thinking?: string;
  readonly from: number;
}

export interface Context {
  readonly system: string;
  /** What is told of the project and the session before the conversation (`shown`); empty in older records. */
  readonly here: string;
  readonly tools: readonly ToolDeclaration[];
  /** The parts of both, where the record has them. */
  readonly told?: Told;
  readonly messages: readonly Message[];
  /** The turn the conversation stands at: the last one started, or where an undo pointed. `0` before any. */
  readonly current: number;
  /** How hard the models were asked to think, since what stands before the conversation was last another; not there before anything was asked. */
  readonly thought?: readonly Thought[];
  /** The line of the `forgot` in force, whose note stands first in `messages`. */
  readonly forgot?: Source;
  /** What the service last counted on this branch since, the question and its answer; `messages` from `upTo` on came after. */
  readonly counted?: { readonly tokens: number; readonly upTo: number };
  /** The last value of each setting (`set`), in file order. */
  readonly settings: Readonly<Record<string, unknown>>;
  readonly problems: readonly string[];
}

/** Reads another session's record, for a fork's `from`. */
export type Loader = (session: string) => Read | undefined;

/** The note that stands for what came before a call whose result is missing. */
export const LOST_RESULT = 'No result was recorded: the program stopped before this call finished. Whether it ran is unknown.';

/** What the note of a `forgot` says besides, when steps before it were kept. */
export const KEPT_STEPS = 'The last steps before this was written follow as they were.';

interface Turn {
  readonly after: number;
  readonly lines: Line[];
}

interface Walk {
  readonly id: string;
  /** Lines before the first turn, and the lines of each turn on the chain, in order. */
  readonly items: readonly Line[];
  /** The calls made from inside another, of the whole record: in a command that went on in the background, one's lines may lie in several turns, or in none. */
  readonly nested: readonly string[];
  readonly settings: Record<string, unknown>;
  readonly current: number;
  /** Every turn begun, and the one that has no end yet. */
  readonly turns: ReadonlyMap<number, Turn>;
  readonly open?: number;
}

/** The turns of a record, the lines outside turns, and the turn it stands at. */
function walkOf(read: Read, upTo: number | undefined, problems: string[], before?: number): Walk {
  const lines = read.lines;
  const first = lines[0];
  const id = first?.kind === 'session' ? first.id : '';
  const turns = new Map<number, Turn>();
  const prelude: Line[] = [];
  const settings: Record<string, unknown> = {};
  let open: (Turn & { readonly n: number }) | undefined;
  let current = 0;
  for (const line of lines) {
    switch (line.kind) {
      case 'turn-start': {
        open = { n: line.n, after: line.after, lines: [line] };
        if (turns.has(line.n)) problems.push(`turn ${String(line.n)} started twice (line ${String(line.line)})`);
        turns.set(line.n, open);
        current = line.n;
        break;
      }
      case 'turn-end':
        open?.lines.push(line);
        open = undefined;
        break;
      case 'undo':
        current = line.to;
        break;
      case 'set':
        // A fork reads its parent's settings only up to the turn it forked after.
        if (upTo === undefined || current <= upTo) settings[line.what] = line.to;
        break;
      case 'session':
        break;
      default:
        if (open !== undefined) open.lines.push(line);
        else prelude.push(line);
    }
  }
  if (upTo !== undefined) current = upTo;
  const chain: number[] = [];
  const seen = new Set<number>();
  for (let n = current; n !== 0; ) {
    const turn = turns.get(n);
    if (turn === undefined || seen.has(n)) {
      problems.push(`turn ${String(n)} is ${turn === undefined ? 'not in the record' : 'its own ancestor'}; the chain stops there`);
      break;
    }
    seen.add(n);
    chain.push(n);
    n = turn.after;
  }
  chain.reverse();
  // A fork with a line takes the turn it forked in only up to that line (the step that forked it is not part of it).
  const items = [...prelude, ...chain.flatMap((n) => (turns.get(n)?.lines ?? []).filter((line) => before === undefined || n !== upTo || line.line < before))];
  return { id, items, nested: lines.flatMap((line) => (line.kind === 'call' && line.parent !== undefined ? [line.id] : [])), settings, current, turns, ...(open === undefined ? {} : { open: open.n }) };
}

/** The texts of the parts a text ends with, by their lengths, and what stands before them; undefined when it is not made of them. */
function cutInto(text: string, parts: readonly ShownPart[]): { readonly begins: string; readonly texts: ReadonlyMap<string, string> } | undefined {
  const texts = new Map<string, string>();
  let end = text.length;
  for (const { heading, chars = 0 } of parts.toReversed()) {
    const from = end - chars;
    if (chars > 0 && (from < 0 || !text.startsWith(heading, from) || (from > 0 && !text.startsWith('\n\n', from - 2)))) return undefined;
    texts.set(heading, text.slice(from, end));
    if (chars > 0) end = Math.max(0, from - 2);
  }
  return { begins: text.slice(0, end), texts };
}

/** What the model knows by now of what it was told, after a line that says some of it; `system` and `here` as they are with it. */
function toldBy(line: ShownFact, source: Source, before: Told | undefined, system: string, here: string): Told | undefined {
  // Written by a version that does not say what its texts are made of.
  if (line.parts === undefined) return line.system === undefined && line.here === undefined ? before : undefined;
  const known = ({ chars: _chars, gone: _gone, ...part }: ShownPart) => ({ ...part, at: line.at });
  if (line.parts.some((part) => part.chars !== undefined)) {
    const [first, then] = [cutInto(system, line.parts.filter((part) => part.here !== true)), cutInto(here, line.parts.filter((part) => part.here === true))];
    if (first === undefined || then === undefined || then.begins !== '') return undefined;
    return { begins: first.begins, parts: line.parts.map((part) => ({ ...known(part), text: (part.here === true ? then : first).texts.get(part.heading)! })), source };
  }
  if (before === undefined) return undefined;
  const parts = new Map(before.parts.map((part) => [part.heading, part]));
  for (const part of line.parts) {
    if (part.gone === true) parts.delete(part.heading);
    else parts.set(part.heading, known(part));
  }
  return { begins: before.begins, parts: [...parts.values()], source };
}

const partsOf = (line: { readonly text?: string; readonly parts?: readonly Part[]; readonly file?: string }): Part[] => {
  const parts: Part[] = [...(line.parts ?? (line.text === undefined ? [] : [{ type: 'text' as const, text: line.text }]))];
  if (line.file !== undefined) parts.push({ type: 'file', path: line.file });
  return parts;
};

/** The conversation as it is read, line by line. */
interface Reading {
  /** Calls made from inside another: recorded, never sent; their gates and results are skipped too. */
  readonly nested: Set<string>;
  readonly settings: Record<string, unknown>;
  /** Whether a result of this call was read as the model's own: it was not known to be of a nested one. */
  answered(call: string): boolean;
  /** Whether this line is something of the conversation: not so of a gate, a snapshot, or what a script called. */
  tells(line: Line): boolean;
  take(session: string, line: Line): void;
  /** The context as it stands, `current` the turn it stands at. What is read after this changes nothing in it. */
  now(current: number, before: readonly string[]): Context;
}

/** With one more answer, which stands at `at` in the messages. */
function thoughtOn(before: Thought[], { asked, thinking }: { readonly asked?: string; readonly thinking?: string }, at: number): Thought[] {
  const last = before.findLast((one) => one.by === asked);
  if (last !== undefined && last.thinking === thinking) return before;
  // One that came to nothing there, and is asked again another way, says nothing.
  return [...before.filter((one) => one !== last || one.from !== at), { ...(asked === undefined ? {} : { by: asked }), ...(thinking === undefined ? {} : { thinking }), from: at }];
}

function reading(): Reading {
  let system = '';
  let here = '';
  let tools: ToolDeclaration[] = [];
  let told: Told | undefined;
  let messages: Message[] = [];
  let forgot: Source | undefined;
  let counted: { readonly tokens: number; readonly upTo: number } | undefined;
  let thought: Thought[] = [];
  const problems: string[] = [];
  const settings: Record<string, unknown> = {};
  const nested = new Set<string>();
  const answered = new Set<string>();
  /** The model's message of the step being read, while its calls wait for their results. */
  let step: { message: Extract<Message, { role: 'assistant' }>; results: Map<string, Extract<Message, { role: 'tool' }>> } | undefined;

  /** The step's results go right after its calls, in the calls' order (section 2.3); a missing one is marked lost. */
  const endStep = (to: Message[], wrong: string[]): void => {
    if (step === undefined) return;
    for (const call of step.message.calls) {
      const result = step.results.get(call.id);
      if (result !== undefined) to.push(result);
      else {
        to.push({ role: 'tool', call: call.id, ok: false, parts: [{ type: 'text', text: LOST_RESULT }], source: step.message.source });
        wrong.push(`call ${call.id} has no result`);
      }
    }
  };
  const closeStep = (): void => {
    endStep(messages, problems);
    step = undefined;
  };

  return {
    nested,
    settings,
    answered: (call) => answered.has(call),
    tells(line) {
      if (line.kind === 'call') return line.parent === undefined;
      return line.kind === 'result' ? !nested.has(line.call) : line.kind === 'shown' || line.kind === 'model' || line.kind === 'said' || line.kind === 'forgot';
    },
    take(session, line) {
      const source = { session, line: line.line };
      switch (line.kind) {
        case 'shown':
          if (line.system !== undefined) system = line.system;
          // A whole one (with `tools`) without it is from before there was one: all of it is in its system text.
          here = line.here ?? (line.tools === undefined ? here : '');
          if (line.tools !== undefined) tools = [...line.tools];
          if (line.toolsRemoved !== undefined) tools = tools.filter((tool) => !line.toolsRemoved?.includes(tool.name));
          if (line.toolsAdded !== undefined) tools = [...tools.filter((tool) => !line.toolsAdded?.some((added) => added.name === tool.name)), ...line.toolsAdded];
          told = toldBy(line, source, told, system, here);
          if ([line.system, line.here, line.tools, line.toolsAdded, line.toolsRemoved].some((its) => its !== undefined)) thought = [];
          break;
        case 'model': {
          // A new answer: whatever the last step left open is closed first.
          closeStep();
          const read = (line.in ?? 0) + (line.cacheRead ?? 0) + (line.cacheWrite ?? 0);
          if (read > 0 && line.estimated !== true && line.handoff !== true) counted = { tokens: read + (line.out ?? 0), upTo: messages.length };
          // Not where another stood in for it, nor of a question that did not reach its service.
          if (line.standIn === undefined && line.handoff !== true && (read > 0 || line.thinking !== undefined)) thought = thoughtOn(thought, line, messages.length);
          break;
        }
        case 'said':
          // Asked for and answered: sent on, a request that led to no `forgot` would be answered again.
          if (line.handoff === true) break;
          if (line.who === 'agent') {
            closeStep();
            const message = { role: 'assistant' as const, parts: partsOf(line), calls: [], source };
            messages.push(message);
            step = { message, results: new Map() };
          } else {
            closeStep();
            messages.push({ role: 'user', who: line.who, parts: partsOf(line), source });
          }
          break;
        case 'call': {
          if (line.parent !== undefined) break;
          if (step === undefined || step.results.size > 0) {
            // Calls with no words before them: the model's message is just the calls.
            closeStep();
            const message = { role: 'assistant' as const, parts: [], calls: [], source };
            messages.push(message);
            step = { message, results: new Map() };
          }
          const call: ContextCall = { id: line.id, tool: line.tool, args: line.args, ...(line.argsText === undefined ? {} : { argsText: line.argsText }), ...(line.given === undefined ? {} : { given: line.given }) };
          step.message = { ...step.message, calls: [...step.message.calls, call] };
          messages[messages.length - 1] = step.message;
          break;
        }
        case 'result': {
          if (nested.has(line.call)) break;
          answered.add(line.call);
          const result = { role: 'tool' as const, call: line.call, ok: line.ok, parts: partsOf(line), source };
          if (step?.message.calls.some((call) => call.id === line.call) === true) step.results.set(line.call, result);
          else problems.push(`result for ${line.call} (line ${String(line.line)}) has no call in this step`);
          break;
        }
        case 'forgot': {
          closeStep();
          // A forgot in a session this one forked from applies too: the parent's context had it at the fork.
          const kept = messages.filter((message) => message.source.session === session && message.source.line >= line.keep_from);
          // A result kept without its call cannot be sent: the tail starts after it.
          const calls = new Set(kept.flatMap((message) => (message.role === 'assistant' ? message.calls.map((call) => call.id) : [])));
          const whole = kept.filter((message) => message.role !== 'tool' || calls.has(message.call));
          if (whole.length !== kept.length) problems.push(`forgot at line ${String(line.line)} splits a call from its result`);
          const without = new Map(line.without?.map(({ call, note }) => [call, note]));
          const tail = without.size === 0 ? whole : whole.map((message) => (message.role === 'tool' && without.has(message.call) ? { ...message, parts: [{ type: 'text' as const, text: without.get(message.call)! }] } : message));
          messages = [{ role: 'user', who: 'app', parts: [{ type: 'text', text: tail.length === 0 ? line.note : `${line.note}\n\n${KEPT_STEPS}` }], source }, ...tail];
          [forgot, counted, thought] = [source, undefined, []];
          break;
        }
        default:
          // gate, turn-start, turn-end: structure, not context.
          break;
      }
    },
    now(current, before) {
      const [all, wrong] = [[...messages], [...before, ...problems]];
      // The step stays open: its results may still come.
      endStep(all, wrong);
      // The answer it counted is the message after.
      const its = counted !== undefined && all[counted.upTo]?.role === 'assistant' ? { ...counted, upTo: counted.upTo + 1 } : counted;
      return { system, here, tools, ...(told === undefined ? {} : { told }), messages: all, current, ...(thought.length === 0 ? {} : { thought }), ...(forgot === undefined ? {} : { forgot }), ...(its === undefined ? {} : { counted: its }), settings: { ...settings }, problems: wrong };
    },
  };
}

/** A record read from its beginning, with those it goes on from; `last`: its own walk, `problems`: what was wrong with the turns. */
function readAll(read: Read, load: Loader | undefined, upTo: number | undefined): { readonly its: Reading; readonly last: Walk; readonly problems: readonly string[] } {
  const problems: string[] = [];
  const walks: Walk[] = [];
  // A fork continues its parent's chain: walk up through `from` and read the oldest first.
  let read_: Read | undefined = read;
  let at = upTo;
  let before: number | undefined;
  const visited = new Set<string>();
  while (read_ !== undefined) {
    const walk = walkOf(read_, at, problems, before);
    walks.unshift(walk);
    const head = read_.lines[0];
    const from = head?.kind === 'session' ? head.from : null;
    if (from === null || !('session' in from)) break;
    if (visited.has(from.session) || load === undefined) {
      if (load !== undefined) problems.push(`session ${from.session} forks from itself`);
      break;
    }
    visited.add(walk.id);
    read_ = load(from.session);
    if (read_ === undefined) problems.push(`session ${from.session}, which this one forked from, could not be read`);
    at = from.turn;
    before = from.line;
  }
  const its = reading();
  for (const walk of walks) for (const call of walk.nested) its.nested.add(call);
  for (const walk of walks) {
    Object.assign(its.settings, walk.settings);
    for (const line of walk.items) its.take(walk.id, line);
  }
  return { its, last: walks.at(-1)!, problems };
}

/**
 * The context at the turn the record stands at (or, for a fork's parent, after turn `upTo`). `load` reads the
 * session a fork came from; without it, a fork's context starts at the fork.
 */
export function rebuild(read: Read, load?: Loader, upTo?: number): Context {
  const { its, last, problems } = readAll(read, load, upTo);
  return its.now(last.current, problems);
}

/**
 * The same for a record at work, asked for before every question: each time it goes on from what it had read, and gives
 * what `rebuild` gives. Read from its beginning again where a line changes what came before it: an undo, a turn that
 * goes on from another than the last, words written outside any turn; and all along when its turns do not hold together.
 * `as`: how a line is to be read, undefined for not at all; begun anew with every reading from the beginning.
 */
export function rebuilding(load?: Loader, as: () => (line: Line) => Line | undefined = () => (line) => line): (lines: readonly Line[]) => Context {
  let had: { readonly lines: readonly Line[]; read: number; readonly each: (line: Line) => Line | undefined; readonly its: Reading; readonly id: string; readonly turns: Set<number>; open: number | undefined; current: number; readonly problems: readonly string[]; context: Context } | undefined;

  /** Reads one more line; false where it cannot be gone on from. */
  const goOn = (one: NonNullable<typeof had>, line: Line): boolean => {
    switch (line.kind) {
      case 'session':
        return true;
      case 'undo':
        return false;
      case 'set':
        one.its.settings[line.what] = line.to;
        return true;
      case 'turn-start':
        if (line.after !== one.current || line.n === 0 || one.turns.has(line.n)) return false;
        one.turns.add(line.n);
        one.open = one.current = line.n;
        return true;
      case 'turn-end':
        one.open = undefined;
        return true;
      default:
        if (line.kind === 'call' && line.parent !== undefined) {
          if (one.its.answered(line.id)) return false;
          one.its.nested.add(line.id);
        }
        if (!one.its.tells(line)) return true;
        // Outside a turn it comes before all of them; in one that was gone back from, it is not in the conversation.
        if (one.open === undefined || one.open !== one.current) return false;
        one.its.take(one.id, line);
        return true;
    }
  };

  return (lines) => {
    if (had !== undefined && had.lines === lines && had.read === lines.length) return had.context;
    if (had !== undefined && had.lines === lines && had.read > 0 && had.read < lines.length && had.problems.length === 0) {
      const one = had;
      const whole = (): boolean => {
        for (; one.read < lines.length; one.read += 1) {
          const line = one.each(lines[one.read]!);
          if (line !== undefined && !goOn(one, line)) return false;
        }
        return true;
      };
      if (whole()) {
        one.context = one.its.now(one.current, one.problems);
        return one.context;
      }
    }
    const each = as();
    const { its, last, problems } = readAll({ lines: lines.flatMap((line) => each(line) ?? []), torn: false, unknown: [], broken: [] }, load, undefined);
    had = { lines, read: lines.length, each, its, id: last.id, turns: new Set(last.turns.keys()), open: last.open, current: last.current, problems, context: its.now(last.current, problems) };
    return had.context;
  };
}
