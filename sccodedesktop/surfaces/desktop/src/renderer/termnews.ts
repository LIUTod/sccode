/** What a terminal says without being looked at: what is new in it, and how long it has printed nothing. Pure. */

import type { TerminalView } from './terminals.ts';

/** What is printed this soon after it was opened is the shell's own beginning: its greeting, its prompt. */
const BEGINS_MS = 3000;

/**
 * What the person has not seen of one out of sight: the terminal itself, opened by an agent since this window began
 * (`began`), or what it printed since it was last on the screen (`looked`).
 */
export function newsOf(one: Pick<TerminalView, 'by' | 'opened' | 'printed'>, looked: number | undefined, began: number): 'itself' | 'output' | undefined {
  if (looked === undefined && one.by === 'agent' && Date.parse(one.opened) > began) return 'itself';
  if (one.printed === undefined) return undefined;
  const printed = Date.parse(one.printed);
  return printed > (looked ?? began) && printed > Date.parse(one.opened) + BEGINS_MS ? 'output' : undefined;
}

/** Those at work before the service ended that are not there after: told by when they were opened, for the next service gives the same ids again. */
export function endedIn<T extends Pick<TerminalView, 'id' | 'opened' | 'exited'>>(before: readonly T[], after: readonly Pick<TerminalView, 'id' | 'opened'>[]): readonly T[] {
  const there = new Set(after.map((one) => `${one.id} ${one.opened}`));
  return before.filter((one) => one.exited === undefined && !there.has(`${one.id} ${one.opened}`));
}

/** Below this it is not said: a program at work pauses that long between lines. */
export const QUIET_MS = 3000;

/** How long nothing was printed, in the unit it is said in, and when that will be another number. Nothing runs in between. */
export function quietFor(ms: number): { readonly n: number; readonly unit: 'seconds' | 'minutes' | 'hours'; readonly next: number } | { readonly next: number } {
  if (ms < QUIET_MS) return { next: QUIET_MS - ms };
  const [unit, size] = ms < 60_000 ? (['seconds', 1000] as const) : ms < 3_600_000 ? (['minutes', 60_000] as const) : (['hours', 3_600_000] as const);
  const n = Math.floor(ms / size);
  return { n, unit, next: (n + 1) * size - ms };
}
