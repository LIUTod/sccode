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

/**
 * A reading that begins with `begin` and takes each line with `see`. What it answers is its own and goes on changing:
 * it is used at once, not kept.
 */
export function scanned<S>(begin: () => S, see: (seen: S, line: Line) => void): (lines: readonly Line[]) => S {
  /** By the first line: the same object in every list a line was added to. */
  const readings = new WeakMap<Line, Reading<S>>();
  return (lines) => {
    const first = lines[0];
    if (first === undefined) return begin();
    const had = readings.get(first);
    const reading: Reading<S> = had !== undefined && had.count <= lines.length && lines[had.count - 1] === had.last ? had : { seen: begin(), count: 0, last: undefined };
    for (; reading.count < lines.length; reading.count += 1) see(reading.seen, lines[reading.count]!);
    reading.last = lines.at(-1);
    readings.set(first, reading);
    return reading.seen;
  };
}
