/**
 * How many members work at the same time, over all sessions of this computer. Each has commands, tests and builds of its
 * own under way, and more of them than the computer has cores and memory for would hold up all of them, and everything
 * else the person does. Those given a task beyond that wait in line; one the person speaks to does not. One that waits
 * for the person's word does nothing meanwhile: its place is another's until it has it.
 */

import { availableParallelism, totalmem } from 'node:os';

const GIB = 2 ** 30;
/** One for each core and each 2 GiB of memory, whichever is fewer: 4 on a computer with 8 GiB. */
export const placesOn = (cores: number, memory: number): number => Math.max(2, Math.min(12, cores, Math.round(memory / GIB / 2)));

export class Places {
  readonly most: number;
  #taken = 0;
  readonly #line: (() => void)[] = [];

  constructor(most: number) {
    this.most = most;
  }

  /** A place now or when one is free, in the order asked, or before all others (`first`); `waits` is told when there is none yet. Gives how to leave it; stopped meanwhile, there is nothing to leave. */
  async take(signal: AbortSignal, waits: () => void, first = false): Promise<() => void> {
    if (this.#taken < this.most) this.#taken += 1;
    else if (signal.aborted) return () => {};
    else {
      waits();
      const came = await new Promise<boolean>((done) => {
        const next = (): void => {
          signal.removeEventListener('abort', stop);
          done(true);
        };
        const stop = (): void => {
          this.#line.splice(this.#line.indexOf(next), 1);
          done(false);
        };
        if (first) this.#line.unshift(next);
        else this.#line.push(next);
        signal.addEventListener('abort', stop, { once: true });
      });
      if (!came) return () => {};
    }
    let left = false;
    return () => {
      if (left) return;
      left = true;
      const next = this.#line.shift();
      if (next === undefined) this.#taken -= 1;
      else next();
    };
  }
}

/** A member's place for one turn. */
export class Seat {
  readonly #places: Places;
  readonly #signal: AbortSignal;
  readonly #inLine: (waits: boolean) => void;
  #leave: (() => void) | undefined;
  /** Questions the person has not answered. */
  #open = 0;
  #over = false;

  /** `inLine`: told when it begins to wait for a place, and when it has one. */
  constructor(places: Places, signal: AbortSignal, inLine: (waits: boolean) => void) {
    this.#places = places;
    this.#signal = signal;
    this.#inLine = inLine;
  }

  async take(first = false): Promise<void> {
    const leave = await this.#places.take(this.#signal, () => this.#inLine(true), first);
    this.#inLine(false);
    // The turn ended meanwhile, or asked the person again.
    if (this.#over || this.#open > 0) leave();
    else this.#leave = leave;
  }

  /** Waits for the person without a place; once nothing is asked any more it goes on with the next one free. */
  async asks<T>(answer: Promise<T>): Promise<T> {
    this.#open += 1;
    this.#leave?.();
    this.#leave = undefined;
    try {
      return await answer;
    } finally {
      this.#open -= 1;
      if (this.#open === 0 && !this.#over) await this.take(true);
    }
  }

  /** The turn is over. */
  leave(): void {
    this.#over = true;
    this.#leave?.();
  }
}

/** This computer's. */
export const places = new Places(placesOn(availableParallelism(), totalmem()));
