/**
 * Reading and writing the lines of `records.jsonl`. Pure: no disk here.
 */

import { KINDS, type Fact, type Kind } from './facts.ts';

/** A fact and the line it is on (from 0). Lines are only appended, so a line number never changes. */
export type Line = Fact & { readonly line: number };

/**
 * Thrown for a fact that is in the record all the same: its whole line is in the file, and only that it is safe on the
 * disk could not be made sure of. Nothing is to be done on it, and it is not to be written a second time.
 */
export class Unsure extends Error {
  readonly line: Line;
  constructor(why: string, line: Line) {
    super(why);
    this.line = line;
  }
}

export interface Read {
  /** The facts in file order. Unknown fields are kept as they are. */
  readonly lines: readonly Line[];
  /** The last line was cut short (power lost while writing it): skipped. */
  readonly torn: boolean;
  /** Lines of a kind this reader does not know, skipped (a newer writer added them). */
  readonly unknown: readonly number[];
  /** Lines that are not a JSON object with a `kind`, other than a torn last line. */
  readonly broken: readonly number[];
}

const known = new Set<string>(KINDS);

/** One fact as one line, with its newline. */
export function writeLine(fact: Fact): string {
  return `${JSON.stringify(fact)}\n`;
}

/**
 * The facts of a file's text. Every line keeps its number, including the ones skipped, so a `forgot`'s
 * `keep_from` still points where it was written. A cut-short last line is what a crash leaves: skipped quietly.
 */
export function readLines(text: string): Read {
  const raw = text.split('\n');
  // A file ending in a newline leaves one empty piece after it.
  const complete = text.endsWith('\n') || text === '';
  if (raw.at(-1) === '') raw.pop();
  const lines: Line[] = [];
  const unknown: number[] = [];
  const broken: number[] = [];
  let torn = false;
  raw.forEach((source, line) => {
    const last = line === raw.length - 1;
    let value: unknown;
    try {
      value = JSON.parse(source);
    } catch {
      if (last && !complete) torn = true;
      else broken.push(line);
      return;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof (value as { kind?: unknown }).kind !== 'string') {
      broken.push(line);
      return;
    }
    if (!known.has((value as { kind: string }).kind)) {
      unknown.push(line);
      return;
    }
    lines.push({ ...(value as Fact), line });
  });
  return { lines, torn, unknown, broken };
}

export function isKind<K extends Kind>(kind: K) {
  return (line: Line): line is Extract<Line, { kind: K }> => line.kind === kind;
}
