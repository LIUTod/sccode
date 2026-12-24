/**
 * Pages nobody looks at and no agent works on, over all sessions. Each is a program of its own with a site's whole
 * memory, and many are never gone back to: the ones at rest longest are let go of, as browsers do with tabs, and are
 * loaded again when they are next wanted (`Page.letGo`).
 */

import { totalmem } from 'node:os';

export interface Sleeper {
  /** Gives its document's memory back; false when something on it would be lost by that, and it stays. */
  letGo(): Promise<boolean>;
}

/** How many stay whole at rest: one for each 2 GiB of memory, 4 on a computer with 8 GiB. */
export const restingOn = (memory: number): number => Math.max(2, Math.min(12, Math.round(memory / 2 ** 31)));
/** More than that: at rest this long at least. */
const LEAST_MS = 2 * 60_000;
/** However few they are. */
const LONG_MS = 30 * 60_000;

export class Resting {
  readonly #most: number;
  /** Since when, the longest first. */
  readonly #since = new Map<Sleeper, number>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(most: number) {
    this.#most = most;
  }

  rests(page: Sleeper): void {
    this.#since.delete(page);
    this.#since.set(page, performance.now());
    this.#look();
  }
  /** Wanted again, or closed. */
  over(page: Sleeper): void {
    this.#since.delete(page);
  }

  #look(): void {
    clearTimeout(this.#timer);
    const at = performance.now();
    let next = Number.POSITIVE_INFINITY;
    let more = this.#since.size - this.#most;
    for (const [page, since] of this.#since) {
      const due = since + (more > 0 ? LEAST_MS : LONG_MS);
      more -= 1;
      if (due > at) next = Math.min(next, due);
      else {
        // Asked once: one that stays is asked again after it was next used.
        this.#since.delete(page);
        void page.letGo().catch(() => undefined);
      }
    }
    if (next === Number.POSITIVE_INFINITY) return;
    this.#timer = setTimeout(() => this.#look(), next - at);
    this.#timer.unref();
  }
}

/** This computer's. */
export const resting = new Resting(restingOn(totalmem()));
