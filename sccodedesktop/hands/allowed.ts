/** The time something may take: a command until it is stopped, or what a turn waits for until it goes on in the background. It stands still while it is held (the person is asked something meanwhile). */
export class Allowed {
  readonly #tell: () => void;
  #left: number;
  #since = performance.now();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #held = 0;
  #over = false;
  #done = false;

  /** `over`: called once `ms` have passed, not counting what it was held for; again after each time it is held from then on. */
  constructor(ms: number, over: () => void) {
    this.#tell = over;
    this.#left = ms;
    this.#run();
  }

  #run(): void {
    this.#since = performance.now();
    this.#timer = setTimeout(() => {
      this.#over = true;
      this.#tell();
    }, Math.max(0, this.#left));
  }

  /** Stands still until what this returns is called; held by several, until the last of them. */
  hold(): () => void {
    if (this.#held === 0) {
      clearTimeout(this.#timer);
      this.#left -= performance.now() - this.#since;
    }
    this.#held += 1;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.#held -= 1;
      if (this.#held === 0 && !this.#done) this.#run();
    };
  }

  /** Whether it stands still now. */
  get held(): boolean {
    return this.#held > 0;
  }

  /** Whether all of it has passed, and nothing holds it. */
  get over(): boolean {
    return this.#over && !this.held;
  }

  /** What is left of it now (ms). */
  left(): number {
    return Math.max(0, this.held ? this.#left : this.#left - (performance.now() - this.#since));
  }

  /** What was timed is over. */
  end(): void {
    this.#done = true;
    clearTimeout(this.#timer);
  }
}
