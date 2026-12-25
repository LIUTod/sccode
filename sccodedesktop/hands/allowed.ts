/** The time a command may take: it stands still while the command is held (a call inside it has the person asked). */
export class Allowed {
  readonly #over: () => void;
  #left: number;
  #since = performance.now();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #held = 0;
  #done = false;

  /** `over`: called once `ms` have passed, not counting what it was held for. */
  constructor(ms: number, over: () => void) {
    this.#over = over;
    this.#left = ms;
    this.#run();
  }

  #run(): void {
    this.#since = performance.now();
    this.#timer = setTimeout(this.#over, Math.max(0, this.#left));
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
