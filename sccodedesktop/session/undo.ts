/**
 * Undo: carry on from after turn `to`, and put the files the hands changed back as they
 * were there. Turns form a tree, so `to` may be on another branch: the files go from how this branch left them to how
 * that one did — back to where the two branches part, then forward along the other.
 *
 * A file is only put back when it is as the record says this branch left it; if someone changed it since (the
 * person, a command), it is left alone and said, for the person to decide. Files commands changed are not in the
 * record, and cannot be put back.
 */

import type { Change, Line, RestoreFact } from '@sccode/home/format';

export interface Step {
  readonly path: string;
  /** How it should be after the undo: a kept content (`files/<hash>`), or absent (the file did not exist). */
  readonly to?: string;
  /** How this branch left it, which is what the disk should hold now; absent: it should not exist. */
  readonly now?: string;
}

/** The turns from `n` back to the start, along `after`. */
export function chainOf(lines: readonly Line[], n: number): number[] {
  const after = new Map<number, number>();
  for (const line of lines) if (line.kind === 'turn-start') after.set(line.n, line.after);
  const chain: number[] = [];
  for (let at: number | undefined = n; at !== undefined && at !== 0; at = after.get(at)) {
    if (chain.includes(at)) break;
    chain.push(at);
  }
  return chain;
}

/** The turn a record stands at: the last one begun, or where the last undo went back to. */
export function standsAt(lines: readonly Line[]): number {
  const last = lines.findLast((line) => line.kind === 'turn-start' || line.kind === 'undo');
  return last?.kind === 'turn-start' ? last.n : last?.kind === 'undo' ? last.to : 0;
}

/** Every change the file hands recorded, with the turn it was made in, in the order made. */
export function recordedChanges(lines: readonly Line[]): { readonly turn: number; readonly change: Change }[] {
  const found: { turn: number; change: Change }[] = [];
  let turn: number | undefined;
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    // Between two turns: a call inside a command that went on in the background.
    else if (line.kind === 'undo') turn = line.to;
    else if (line.kind === 'result' && turn !== undefined) for (const change of line.changed ?? []) found.push({ turn, change });
  }
  return found;
}

/** The turns an undo from `from` to `to` passes through: back along this branch, then forward along the other. */
export function turnsBetween(lines: readonly Line[], from: number, to: number): number[] {
  const here = chainOf(lines, from);
  const there = chainOf(lines, to);
  return [...here.filter((turn) => !there.includes(turn)), ...there.filter((turn) => !here.includes(turn))];
}

/** Files the person put back (`takeback.ts`), on the branch the record stands on, in the order made. */
export function restoresOn(lines: readonly Line[], stands: number = standsAt(lines)): (RestoreFact & { readonly line: number })[] {
  const here = new Set([0, ...chainOf(lines, stands)]);
  let at = 0;
  const found: (RestoreFact & { readonly line: number })[] = [];
  for (const line of lines) {
    if (line.kind === 'turn-start') at = line.n;
    else if (line.kind === 'undo') at = line.to;
    else if (line.kind === 'restore' && here.has(at)) found.push(line);
  }
  return found;
}

/** What several of them came to, each file once; one that was put back and then again as it was is not among them. */
export function together(restores: readonly Pick<RestoreFact, 'changed' | 'part'>[]): (Change & { readonly part: boolean })[] {
  // Every state each file went through; one it came back to is where it stands.
  const files = new Map<string, { ref: string | undefined; part: boolean }[]>();
  for (const restore of restores)
    for (const change of restore.changed) {
      const states = files.get(change.path) ?? [{ ref: change.before, part: false }];
      const had = states.findIndex((state) => state.ref === change.after);
      files.set(change.path, had >= 0 ? states.slice(0, had + 1) : [...states, { ref: change.after, part: restore.part === true }]);
    }
  return [...files].flatMap(([path, states]) => {
    const [first, last] = [states[0]!, states.at(-1)!];
    return states.length === 1 ? [] : [{ path, ...(first.ref === undefined ? {} : { before: first.ref }), ...(last.ref === undefined ? {} : { after: last.ref }), part: last.part }];
  });
}

/**
 * What to do to every file, to go from turn `from` (where things stand) to turn `to`. `all`: each turn's changes in
 * the order made — what the hands recorded, unless the session knows better (its snapshots see every change).
 */
export function planUndo(lines: readonly Line[], from: number, to: number, all: readonly { readonly turn: number; readonly change: Change }[] = recordedChanges(lines)): Step[] {
  const here = chainOf(lines, from);
  const there = new Set(chainOf(lines, to));
  // Where the branches part: the latest turn on both (0, the start, when none).
  const leaving = new Set(here.filter((turn) => !there.has(turn)));
  const common = new Set(here.filter((turn) => there.has(turn)));
  const arriving = new Set([...there].filter((turn) => !common.has(turn)));
  const steps = new Map<string, { to?: string; now?: string; known: boolean }>();
  const step = (path: string) => steps.get(path) ?? steps.set(path, { known: false }).get(path)!;
  // Back along this branch: each file to how it was before this branch first changed it.
  for (const { turn, change } of all) {
    if (!leaving.has(turn)) continue;
    const s = step(change.path);
    if (!s.known) {
      s.known = true;
      if (change.before !== undefined) s.to = change.before;
    }
    if (change.after !== undefined) s.now = change.after;
    else delete s.now;
  }
  // Forward along the other: each file to how that branch last left it.
  for (const { turn, change } of all) {
    if (!arriving.has(turn)) continue;
    const s = step(change.path);
    // Untouched on this branch: it should be as it was where the branches part, which is before that branch's first change.
    if (s.now === undefined && !s.known) {
      s.known = true;
      if (change.before !== undefined) s.now = change.before;
    }
    if (change.after !== undefined) s.to = change.after;
    else delete s.to;
  }
  return [...steps.entries()]
    .filter(([, s]) => s.to !== s.now)
    .map(([path, s]) => ({ path, ...(s.to === undefined ? {} : { to: s.to }), ...(s.now === undefined ? {} : { now: s.now }) }));
}
