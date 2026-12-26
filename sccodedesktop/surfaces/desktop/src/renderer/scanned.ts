/**
 * What is read out of a session's record line by line. When a line is added, the reading goes on from where it was: a
 * step then costs the same at the end of a session of thousands of turns as in a new one. A record fetched anew, or
 * another one, is read from its beginning.
 */

import type { Line } from './store.ts';

interface Reading<S> {
  readonly seen: S;
  count: number;
  last: Line | undefined;
}

/** All the readings there are. */
const all: ((lines: readonly Line[]) => unknown)[] = [];
/** A record that comes a part at a time (`opening.ts`), read by all of them as far as it is there: none has the whole to read at once. */
export const scanAll = (lines: readonly Line[]): void => {
  for (const reading of all) reading(lines);
};

/**
 * A reading that begins with `begin` and takes each line with `see`. What it answers is its own and goes on changing:
 * it is used at once, not kept.
 */
export function scanned<S>(begin: () => S, see: (seen: S, line: Line) => void): (lines: readonly Line[]) => S {
  /** By the first line: the same object in every list a line was added to. */
  const readings = new WeakMap<Line, Reading<S>>();
  const reading = (lines: readonly Line[]): S => {
    const first = lines[0];
    if (first === undefined) return begin();
    const had = readings.get(first);
    const its: Reading<S> = had !== undefined && had.count <= lines.length && lines[had.count - 1] === had.last ? had : { seen: begin(), count: 0, last: undefined };
    for (; its.count < lines.length; its.count += 1) see(its.seen, lines[its.count]!);
    its.last = lines.at(-1);
    readings.set(first, its);
    return its.seen;
  };
  all.push(reading);
  return reading;
}
