/**
 * What a face is told of an action the person is asked about (`protocol.ts`, `Asked`; `hands/lock/lock.ts`, `Asking`):
 * what in a command made it ask, what in it cannot be taken back, and for a file the change itself, cut down to what
 * changes and the lines around it, so a small edit of a large file is a small message.
 */

import type { Asking, Danger, Proposed } from '@sccode/hands';

/** A change to a file, as the person sees it before saying yes: the lines around what changes, before and after. */
export interface ProposedChange {
  readonly path: string;
  /** The lines there now, from line `line`; absent when there is no such file yet. */
  readonly before?: string;
  readonly after: string;
  /** The number of the first line shown, from 1. */
  readonly line: number;
  /** Lines of the change not shown: it is longer than what is sent. */
  readonly cut?: number;
}

export interface AskedAbout {
  readonly dangers?: readonly Danger[];
  readonly marks?: readonly { readonly start: number; readonly end: number }[];
  readonly change?: ProposedChange;
  /** The file of the person's rules cannot be read, and why, naming it: every step is asked about until it can. */
  readonly unread?: string;
  /** The project lies on this server: what is asked about is there, and so are the paths. */
  readonly on?: string;
}

/** Lines kept around a change. */
const AROUND = 3;
/** The most lines of a change sent, on each side, and the longest a line is sent. */
export const CHANGE_LINES = 400;
const LINE_CHARACTERS = 500;

export function changeOf(path: string, proposed: Proposed): ProposedChange {
  const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/));
  const before = lines(proposed.before ?? '');
  const after = lines(proposed.after);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const from = Math.max(0, head - AROUND);
  const shown = (all: readonly string[]): { text: string; cut: number } => {
    const part = all.slice(from, Math.min(all.length, all.length - tail + AROUND));
    return { text: part.slice(0, CHANGE_LINES).map((line) => (line.length > LINE_CHARACTERS ? `${line.slice(0, LINE_CHARACTERS)}…` : line)).join('\n'), cut: Math.max(0, part.length - CHANGE_LINES) };
  };
  const was = shown(before);
  const is = shown(after);
  const cut = Math.max(was.cut, is.cut);
  return { path, ...(proposed.before === undefined ? {} : { before: was.text }), after: is.text, line: from + 1, ...(cut === 0 ? {} : { cut }) };
}

export function askedAbout(asking: Asking): AskedAbout {
  const { action, dangers, marks, unread, on } = asking;
  const proposed = action.kind === 'write' || action.kind === 'seed' ? action.proposed?.() : undefined;
  return {
    ...(dangers === undefined || dangers.length === 0 ? {} : { dangers }),
    ...(marks === undefined || marks.length === 0 ? {} : { marks: marks.map(({ start, end }) => ({ start, end })) }),
    ...(proposed === undefined || !('path' in action) ? {} : { change: changeOf(on?.named(action.path) ?? action.path, proposed) }),
    ...(unread === undefined ? {} : { unread }),
    ...(on === undefined ? {} : { on: on.name }),
  };
}
