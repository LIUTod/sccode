/**
 * That a process answered nothing for a while, or took much memory: a line in the service's log, for the day someone
 * says that it hung. How long, how much, and what was at work, in numbers: no name, no path, no word of anyone's.
 *
 * It looks once a second, and only while something goes on (`look`): at rest there is no timer, and none keeps a
 * process alive. One held for good says nothing: what started it writes how it was ended (`start.ts`).
 */

/** Held this long is written down (ms): what is shorter is felt as slow, not as hung. */
const HELD_MS = 2000;
const EVERY_MS = 1000;
/** After this many looks with nothing new it rests; and memory is looked at once in as many. */
const ROUND = 10;
/** Of holds within this long of the last one written (ms), only a longer one is: a process that stutters fills no log. */
const APART_MS = 60_000;

/**
 * Memory of one process from which on it is much (MB): an eighth of what a computer of 8 GB has, and half of what the
 * runtime lets a program there take before it ends it.
 */
const MUCH_MB = 1024;

export interface StrainSetup {
  readonly log: (line: string) => void;
  readonly who: string;
  /** What is at work, in numbers. */
  readonly running: () => string;
  /** What each of the processes looked after takes, in MB. */
  readonly memory: () => Readonly<Record<string, number>>;
  /** From where on it is much (`MUCH_MB`). Written once; again only after it was a quarter below that. */
  readonly muchMb?: number;
  /**
   * How long the loop has waited with nothing to do, in all (ms): a computer that slept, and a timer the system held
   * back, are that. Without it, a look that comes late is taken for a hold: it is to `rest` when either may happen.
   */
  readonly waited?: () => number;
  /** Looks until it rests by itself. */
  readonly round?: number;
  readonly heldMs?: number;
  readonly everyMs?: number;
  readonly now?: () => number;
}

export interface Strain {
  /** Something goes on. */
  look(): void;
  /** Nothing is looked at until the next `look`. */
  rest(): void;
}

export function watchStrain({ log, who, running, memory, muchMb = MUCH_MB, waited, round = ROUND, heldMs = HELD_MS, everyMs = EVERY_MS, now = () => performance.now() }: StrainSetup): Strain {
  const read = (): { readonly at: number; readonly idle: number; readonly cpu: NodeJS.CpuUsage } => ({ at: now(), idle: waited?.() ?? 0, cpu: process.cpuUsage() });
  let timer: ReturnType<typeof setInterval> | undefined;
  let last = read();
  let looks = 0;
  let quiet = 0;
  let written: { readonly at: number; readonly ms: number } | undefined;
  const much = new Set<string>();
  const rest = (): void => {
    clearInterval(timer);
    timer = undefined;
  };
  const beat = (): void => {
    const before = last;
    last = read();
    const held = last.at - before.at - (waited === undefined ? everyMs : last.idle - before.idle);
    if (held >= heldMs && (written === undefined || last.at - written.at >= APART_MS || held > written.ms)) {
      written = { at: last.at, ms: held };
      const cpu = last.cpu.user + last.cpu.system - before.cpu.user - before.cpu.system;
      log(`${who} answered nothing for ${(held / 1000).toFixed(1)} s, computing for ${(cpu / 1_000_000).toFixed(1)} s: ${running()}`);
    }
    if (looks % ROUND === 0)
      for (const [what, mb] of Object.entries(memory())) {
        if (mb < muchMb * 0.75) much.delete(what);
        else if (mb >= muchMb && !much.has(what)) {
          much.add(what);
          log(`${what} takes ${String(Math.round(mb))} MB of memory: ${running()}`);
        }
      }
    looks += 1;
    quiet += 1;
    if (quiet >= round) rest();
  };
  return {
    look() {
      quiet = 0;
      if (timer !== undefined) return;
      last = read();
      timer = setInterval(beat, everyMs);
      timer.unref();
    },
    rest,
  };
}
