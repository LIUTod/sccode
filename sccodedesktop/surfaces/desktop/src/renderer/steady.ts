/**
 * The record read once for each line that comes (`transcript`), by everything in the window that shows it. A line
 * added is read with its own turn only, so a step costs the same in a long session as in a new one; and what it did
 * not touch stays the same object, turns and what is in them, so a view that keeps what it made of a turn
 * (`conversation.tsx`) makes only what changed again. Pure.
 */

import { transcript, type CallView, type Item, type Transcript, type TurnView } from '@sccode/session/transcript';

type Lines = Parameters<typeof transcript>[0];

interface Reading {
  readonly lines: Lines;
  readonly view: Transcript;
  /** Where the last turn shown begins in the lines; undefined when what follows it cannot be read by itself. */
  readonly tail: number | undefined;
  /** The calls made since. */
  readonly calls: ReadonlySet<string>;
}

const read = new WeakMap<Lines, Transcript>();
/** The last reading of each record, by its first line: the same object in every list a line was added to. */
const latest = new WeakMap<Lines[number], Reading>();

/** A call's answer, gate and own steps are each written once: there or not says whether anything changed. */
const sameCall = (was: CallView, now: CallView | undefined): boolean =>
  now !== undefined && was.id === now.id && was.began === now.began && (was.gate === undefined) === (now.gate === undefined) && (was.result === undefined) === (now.result === undefined) && was.nested.length === now.nested.length && was.nested.every((one, at) => sameCall(one, now.nested[at]));

const sameItem = (was: Item | undefined, now: Item): was is Item =>
  was !== undefined && was.kind === now.kind && was.line === now.line && (was.kind !== 'work' || (now.kind === 'work' && was.calls.length === now.calls.length && was.calls.every((call, at) => sameCall(call, now.calls[at]))));

/** The turn as it is now, by the objects of its last reading where they still say the same. */
function kept(was: TurnView | undefined, now: TurnView): TurnView {
  if (was === undefined || was === now || was.started !== now.started) return now;
  const items = now.items.map((item, at) => (sameItem(was.items[at], item) ? was.items[at] : item));
  const same = was.ended === now.ended && was.tokens === now.tokens && was.changed.length === now.changed.length && was.items.length === items.length && items.every((item, at) => item === was.items[at]);
  return same ? was : { ...now, items };
}

/** Whether `lines` are the earlier ones with more after them, all of the last turn shown or after it. */
function grew(had: Reading, lines: Lines): boolean {
  if (had.tail === undefined || lines.length < had.lines.length || lines[had.lines.length - 1] !== had.lines.at(-1)) return false;
  const calls = new Set(had.calls);
  let standing = had.view.current;
  for (const line of lines.slice(had.lines.length)) {
    if (line.kind === 'undo' || line.kind === 'restore') return false;
    if (line.kind === 'turn-start') {
      if (line.after !== standing) return false;
      standing = line.n;
    }
    // A step of an earlier turn: that turn changes too.
    if (line.kind === 'call') {
      if (line.parent !== undefined && !calls.has(line.parent)) return false;
      calls.add(line.id);
    }
    if ((line.kind === 'gate' || line.kind === 'result') && !calls.has(line.call)) return false;
  }
  return true;
}

function reading(lines: Lines, had: Reading | undefined): Transcript {
  if (had !== undefined && grew(had, lines)) {
    const more = transcript(lines.slice(had.tail));
    const last = had.view.turns.at(-1);
    return { turns: [...had.view.turns.slice(0, -1), ...more.turns.map((turn) => (turn.n === last?.n ? kept(last, turn) : turn))], current: more.current, undos: had.view.undos, restores: had.view.restores };
  }
  const view = transcript(lines);
  if (had === undefined) return view;
  const before = new Map(had.view.turns.map((turn) => [turn.n, turn]));
  return { ...view, turns: view.turns.map((turn) => kept(before.get(turn.n), turn)) };
}

/** The turns of a session as they stand: one still open in its record while nothing is at work is over all the same. `unsaved`: why its end could not be written. */
export function turnsNow(turns: readonly TurnView[], running: boolean, unsaved: string | undefined): readonly TurnView[] {
  const last = turns.at(-1);
  if (running || last?.state !== 'running') return turns;
  return [...turns.slice(0, -1), { ...last, ...(unsaved === undefined ? { state: 'lost' } : { state: 'failed', error: unsaved }) }];
}

/** What `make` makes of a turn, made once while nothing in it changed. */
export function ofTurn<T extends object>(make: (turn: TurnView) => T): (turn: TurnView) => T {
  const made = new WeakMap<TurnView, T>();
  return (turn) => {
    const had = made.get(turn) ?? make(turn);
    made.set(turn, had);
    return had;
  };
}

export function transcriptOf(lines: Lines): Transcript {
  const known = read.get(lines);
  if (known !== undefined) return known;
  const first = lines[0];
  const view = reading(lines, first === undefined ? undefined : latest.get(first));
  read.set(lines, view);
  if (first === undefined) return view;
  const n = view.turns.at(-1)?.n;
  const from = n === undefined ? -1 : lines.findLastIndex((line) => line.kind === 'turn-start' && line.n === n);
  const since = from < 0 ? [] : lines.slice(from);
  const calls = new Set<string>();
  // Taken back since, a turn left out begun after it, or a step of an earlier turn that came back in this one: read
  // whole until the next turn begins.
  let alone = from >= 0 && view.current === n;
  for (const line of since) {
    if (line.kind === 'call') {
      if (line.parent !== undefined && !calls.has(line.parent)) alone = false;
      calls.add(line.id);
    } else if (line.kind === 'undo' || line.kind === 'restore' || (line.kind === 'turn-start' && line.n !== n) || ((line.kind === 'gate' || line.kind === 'result') && !calls.has(line.call))) alone = false;
  }
  latest.set(first, { lines, view, tail: alone ? from : undefined, calls });
  return view;
}
