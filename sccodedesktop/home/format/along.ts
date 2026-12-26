import type { Line } from './lines.ts';

/**
 * Something read off a record line by line, gone on with from where it was: a record only grows. The same array, longer
 * than when it was last asked of, is read from there; any other from its beginning, with the same result. What is
 * given is the reader's own and goes on changing: it is looked at, not kept.
 */
export function along<S>(begin: () => S, take: (state: S, line: Line) => void): (lines: readonly Line[]) => S {
  const had = new WeakMap<readonly Line[], { state: S; read: number }>();
  return (lines) => {
    let one = had.get(lines);
    if (one === undefined || one.read > lines.length) had.set(lines, (one = { state: begin(), read: 0 }));
    for (; one.read < lines.length; one.read += 1) take(one.state, lines[one.read]!);
    return one.state;
  };
}

/** How many of these, in the order of the record, are on a line up to number `line`. */
export function upTo(lines: readonly { readonly line: number }[], line: number): number {
  let [from, to] = [0, lines.length];
  while (from < to) {
    const middle = (from + to) >> 1;
    if (lines[middle]!.line <= line) from = middle + 1;
    else to = middle;
  }
  return from;
}
