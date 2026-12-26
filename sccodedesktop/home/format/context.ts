/**
 * What the model sees, rebuilt from the record. The kernel keeps no memory
 * of its own: before every question to the model, the context is rebuilt from here.
 *
 * Total: a damaged record still gives a valid context (every call followed by a result), with what was wrong listed
 * in `problems`.
 */

import type { Part, ToolDeclaration, Who } from './facts.ts';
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

export interface Context {
  readonly system: string;
  /** What is told of the project and the session before the conversation (`shown`); empty in older records. */
  readonly here: string;
  readonly tools: readonly ToolDeclaration[];
  readonly messages: readonly Message[];
  /** The turn the conversation stands at: the last one started, or where an undo pointed. `0` before any. */
  readonly current: number;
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
}

/** The turns of a record, the lines outside turns, and the turn it stands at. */
function walkOf(read: Read, upTo: number | undefined, problems: string[], before?: number): Walk {
  const lines = read.lines;
  const first = lines[0];
  const id = first?.kind === 'session' ? first.id : '';
  const turns = new Map<number, Turn>();
  const prelude: Line[] = [];
  const settings: Record<string, unknown> = {};
  let open: Turn | undefined;
  let current = 0;
  for (const line of lines) {
    switch (line.kind) {
      case 'turn-start': {
        open = { after: line.after, lines: [line] };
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
    chain.unshift(n);
    n = turn.after;
  }
  // A fork with a line takes the turn it forked in only up to that line (the step that forked it is not part of it).
  const items = [...prelude, ...chain.flatMap((n) => (turns.get(n)?.lines ?? []).filter((line) => before === undefined || n !== upTo || line.line < before))];
  return { id, items, nested: lines.flatMap((line) => (line.kind === 'call' && line.parent !== undefined ? [line.id] : [])), settings, current };
}

const partsOf = (line: { readonly text?: string; readonly parts?: readonly Part[]; readonly file?: string }): Part[] => {
  const parts: Part[] = [...(line.parts ?? (line.text === undefined ? [] : [{ type: 'text' as const, text: line.text }]))];
  if (line.file !== undefined) parts.push({ type: 'file', path: line.file });
  return parts;
};

/**
 * The context at the turn the record stands at (or, for a fork's parent, after turn `upTo`). `load` reads the
 * session a fork came from; without it, a fork's context starts at the fork.
 */
export function rebuild(read: Read, load?: Loader, upTo?: number): Context {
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

  let system = '';
  let here = '';
  let tools: ToolDeclaration[] = [];
  let messages: Message[] = [];
  let forgot: Source | undefined;
  let counted: { tokens: number; upTo: number } | undefined;
  const settings: Record<string, unknown> = {};
  /** Nested calls (made from inside another call): recorded, never sent; their gates and results are skipped too. */
  const nested = new Set(walks.flatMap((walk) => walk.nested));
  /** The model's message of the step being read, while its calls wait for their results. */
  let step: { message: Extract<Message, { role: 'assistant' }>; results: Map<string, Extract<Message, { role: 'tool' }>> } | undefined;

  /** The step's results go right after its calls, in the calls' order (section 2.3); a missing one is marked lost. */
  const closeStep = (): void => {
    if (step === undefined) return;
    for (const call of step.message.calls) {
      const result = step.results.get(call.id);
      if (result !== undefined) messages.push(result);
      else {
        messages.push({ role: 'tool', call: call.id, ok: false, parts: [{ type: 'text', text: LOST_RESULT }], source: step.message.source });
        problems.push(`call ${call.id} has no result`);
      }
    }
    step = undefined;
  };

  for (const walk of walks) {
    Object.assign(settings, walk.settings);
    for (const line of walk.items) {
      const source = { session: walk.id, line: line.line };
      switch (line.kind) {
        case 'shown':
          if (line.system !== undefined) system = line.system;
          // A whole one (with `tools`) without it is from before there was one: all of it is in its system text.
          here = line.here ?? (line.tools === undefined ? here : '');
          if (line.tools !== undefined) tools = [...line.tools];
          if (line.toolsRemoved !== undefined) tools = tools.filter((tool) => !line.toolsRemoved?.includes(tool.name));
          if (line.toolsAdded !== undefined) tools = [...tools.filter((tool) => !line.toolsAdded?.some((added) => added.name === tool.name)), ...line.toolsAdded];
          break;
        case 'model': {
          // A new answer: whatever the last step left open is closed first.
          closeStep();
          const read = (line.in ?? 0) + (line.cacheRead ?? 0) + (line.cacheWrite ?? 0);
          if (read > 0 && line.estimated !== true && line.handoff !== true) counted = { tokens: read + (line.out ?? 0), upTo: messages.length };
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
          const result = { role: 'tool' as const, call: line.call, ok: line.ok, parts: partsOf(line), source };
          if (step?.message.calls.some((call) => call.id === line.call) === true) step.results.set(line.call, result);
          else problems.push(`result for ${line.call} (line ${String(line.line)}) has no call in this step`);
          break;
        }
        case 'forgot': {
          closeStep();
          // A forgot in a session this one forked from applies too: the parent's context had it at the fork.
          const kept = messages.filter((message) => message.source.session === walk.id && message.source.line >= line.keep_from);
          // A result kept without its call cannot be sent: the tail starts after it.
          const calls = new Set(kept.flatMap((message) => (message.role === 'assistant' ? message.calls.map((call) => call.id) : [])));
          const whole = kept.filter((message) => message.role !== 'tool' || calls.has(message.call));
          if (whole.length !== kept.length) problems.push(`forgot at line ${String(line.line)} splits a call from its result`);
          const without = new Map(line.without?.map(({ call, note }) => [call, note]));
          const tail = without.size === 0 ? whole : whole.map((message) => (message.role === 'tool' && without.has(message.call) ? { ...message, parts: [{ type: 'text' as const, text: without.get(message.call)! }] } : message));
          messages = [{ role: 'user', who: 'app', parts: [{ type: 'text', text: tail.length === 0 ? line.note : `${line.note}\n\n${KEPT_STEPS}` }], source }, ...tail];
          [forgot, counted] = [source, undefined];
          break;
        }
        default:
          // gate, turn-start, turn-end: structure, not context.
          break;
      }
    }
  }
  closeStep();
  // The answer it counted is the message after.
  if (messages[counted?.upTo ?? Infinity]?.role === 'assistant') counted!.upTo += 1;
  const current = walks.at(-1)?.current ?? 0;
  return { system, here, tools, messages, current, ...(forgot === undefined ? {} : { forgot }), ...(counted === undefined ? {} : { counted }), settings, problems };
}
