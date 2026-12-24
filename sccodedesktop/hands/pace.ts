/**
 * What a program prints is read at the pace the computer has to spare. One that prints without end (a loop, a log at
 * full speed) would otherwise keep the thread that serves every session, and a core of the computer, to itself: past
 * so much without a pause, it is read for a share of the time only. What is not read yet waits in its pipe, and the
 * program with it; nothing is lost. Builds, tests and long files stay under the amount and are never made to wait.
 */

import { performance } from 'node:perf_hooks';

/** Printed without a pause before a program is made to wait at all, in characters. */
export const FREE_CHARACTERS = 8 * 1024 * 1024;
/** Nothing printed for this long: the next word begins anew. */
const CALM_MS = 1000;
/**
 * The thread works at least this long between two rests, and rests at most this long: a terminal whose shell has ended
 * is read for 200 ms more.
 */
const WORK_MS = 12;
const REST_MS = 180;

/** The share of the thread's time a program that prints without end has: seen in a terminal, and out of view. */
export const SEEN = 1 / 4;
export const UNSEEN = 1 / 12;

export class Pace {
  readonly #hold: (on: boolean) => void;
  readonly #share: () => number;
  readonly #free: number;
  /** Characters since it last paused by itself. */
  #flood = 0;
  #last = -Infinity;
  #from: { readonly at: number; readonly loop: ReturnType<typeof performance.eventLoopUtilization> } | undefined;
  #resting: ReturnType<typeof setTimeout> | undefined;

  /** `hold` stops the reading, or lets it go on. */
  constructor(hold: (on: boolean) => void, share: () => number, free = FREE_CHARACTERS) {
    this.#hold = hold;
    this.#share = share;
    this.#free = free;
  }

  /** So many characters were read and dealt with. */
  took(characters: number): void {
    const now = performance.now();
    if (this.#resting === undefined && now - this.#last > CALM_MS) this.#flood = 0;
    this.#last = now;
    this.#flood += characters;
    if (this.#flood < this.#free || this.#resting !== undefined) return;
    if (this.#from === undefined) return void (this.#from = { at: now, loop: performance.eventLoopUtilization() });
    const { active } = performance.eventLoopUtilization(this.#from.loop);
    if (active < WORK_MS) return;
    const rest = Math.min(REST_MS, active / this.#share() - (now - this.#from.at));
    this.#from = undefined;
    // It prints no faster than it may by itself.
    if (rest < 1) return;
    this.#hold(true);
    this.#resting = setTimeout(() => {
      this.#resting = undefined;
      this.#last = performance.now();
      this.#hold(false);
    }, rest);
  }

  /** Read on at once: it is over, or read elsewhere from now on. */
  end(): void {
    if (this.#resting === undefined) return;
    clearTimeout(this.#resting);
    this.#resting = undefined;
    this.#hold(false);
  }
}

/** The same for a program's own streams. */
export const paced = (streams: readonly (NodeJS.ReadableStream | null)[]): Pace =>
  new Pace((on) => {
    for (const stream of streams) if (on) stream?.pause(); else stream?.resume();
  }, () => SEEN);
