/**
 * Git over a whole folder, kept within bounds. One look at a folder at a time, whoever asks: git reads all of it, and
 * the sessions of one project, each with a store of its own, would do so beside each other. What works for one look is
 * ended together, before the next begins. A folder that could not be looked at in time is left alone for a while, by
 * all of them.
 */

import { execFile, type ChildProcess } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { win32 } from 'node:path';

/** Behind the person's own programs, where the system has such an order. */
export function behind(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Over already, or the system does not let it.
  }
}

/**
 * Ends a program at once. One that never started has no number: it is not there, or the system has no room for one more.
 * Until it says so, a signal to it goes to number 0, which is this program itself and all in its group.
 */
export const endNow = (child: ChildProcess): void => void (child.pid !== undefined && child.kill('SIGKILL'));
/** Ends a program with what it started: on Windows the git found on the PATH is mostly a small program in front of git itself (`tools.ts`, `gitAlone`). */
export function endWhole(child: ChildProcess): void {
  if (process.platform !== 'win32' || child.pid === undefined || child.exitCode !== null) return endNow(child);
  execFile(win32.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => endNow(child));
}

/**
 * For git that looks at every file of an index: on macOS its threads for that wait on each other in the system, and
 * take three times the processor for the same answer. On another computer's drive they are what makes it quick.
 */
export const oneThread = (folder: string): readonly string[] => (process.platform !== 'darwin' || folder.startsWith('/Volumes/') ? [] : ['-c', 'core.preloadIndex=false']);

/** The programs at work for one look. `ends`: how one of them is ended. */
export class Round {
  constructor(ends: (child: ChildProcess) => void = endNow) {
    this.#ends = ends;
  }
  readonly #ends: (child: ChildProcess) => void;
  readonly #children = new Set<ChildProcess>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #ended: string | undefined;
  #late = false;

  /** Why it was ended: nothing more is begun for it. */
  get ended(): string | undefined {
    return this.#ended;
  }
  /** It was ended because its time was over. */
  get late(): boolean {
    return this.#late;
  }

  add(child: ChildProcess): void {
    this.#children.add(child);
    const gone = (): void => void this.#children.delete(child);
    child.once('close', gone);
    child.once('error', gone);
  }

  /** From now it may take so long, in the place of what was said before. */
  within(ms: number, why: string): void {
    clearTimeout(this.#timer);
    if (this.#ended !== undefined) return;
    this.#timer = setTimeout(() => {
      this.#late = true;
      void this.end(why);
    }, ms);
  }

  /** Ends what is still at work for it; done once all of that is gone. */
  async end(why: string): Promise<void> {
    clearTimeout(this.#timer);
    this.#ended ??= why;
    const over = [...this.#children].map(
      (child) =>
        new Promise<void>((done) => {
          child.once('close', () => done());
          child.once('error', () => done());
        }),
    );
    for (const child of this.#children) this.#ends(child);
    await Promise.all(over);
  }
}

/** A snapshot, or only a look: the first goes before all who wait to look, and one who looks makes way for it. */
type Kind = 'snapshot' | 'look';
interface Standing {
  readonly kind: Kind;
  readonly makeWay: () => void;
}

const lanes = new Map<string, { at: Standing; readonly waiting: (Standing & { readonly go: () => void })[] }>();

/** Stands in line for a folder; what comes back leaves it again. `makeWay`: asked of one who looks when a snapshot comes. */
export async function enter(folder: string, kind: Kind, makeWay: () => void = () => undefined): Promise<() => void> {
  const own: Standing = { kind, makeWay };
  const lane = lanes.get(folder);
  if (lane === undefined) lanes.set(folder, { at: own, waiting: [] });
  else {
    if (kind === 'snapshot' && lane.at.kind === 'look') lane.at.makeWay();
    await new Promise<void>((go) => {
      const before = kind === 'snapshot' ? lane.waiting.findIndex((one) => one.kind === 'look') : -1;
      lane.waiting.splice(before < 0 ? lane.waiting.length : before, 0, { ...own, go });
    });
  }
  return () => {
    const now = lanes.get(folder)!;
    const next = now.waiting.shift();
    if (next === undefined) return void lanes.delete(folder);
    now.at = next;
    next.go();
  };
}

/** How long nothing is looked at after it took too long; twice as long after each more in a row. */
const REST_MS = 30 * 60_000;
const MOST_TIMES = 6;
interface Slow {
  readonly why: string;
  /** In a row, since it last rested. */
  readonly late: number;
  readonly rests: number;
  readonly until: number;
}
const slow = new Map<string, Slow>();

/** Why nothing is looked at there now; undefined when it may be. `what`: a folder, or a question about one. */
export function restsFor(what: string, now = Date.now()): string | undefined {
  const its = slow.get(what);
  return its === undefined || its.until <= now ? undefined : its.why;
}
/** It took too long. So often in a row (`after`), and it rests: a computer is busy now and then. */
export function tookTooLong(what: string, why: string, after = 1, now = Date.now()): void {
  const { late = 0, rests = 0, until = 0 } = slow.get(what) ?? {};
  if (late + 1 < after) slow.set(what, { why, late: late + 1, rests, until });
  else slow.set(what, { why, late: 0, rests: Math.min(rests + 1, MOST_TIMES), until: now + REST_MS * 2 ** Math.min(rests, MOST_TIMES - 1) });
}
export const wasInTime = (what: string): void => void slow.delete(what);

const asked = new Map<string, { readonly going: Promise<unknown>; next?: Promise<unknown> }>();
function begin<T>(question: string, ask: () => Promise<T>): Promise<T> {
  const going = ask();
  asked.set(question, { going });
  const over = (): void => void asked.delete(question);
  going.then(over, over);
  return going;
}
/** One answer is worked out at a time; all who ask meanwhile get the next, begun when that is over, so none is told of what was before it asked. */
export function oneAtATime<T>(question: string, ask: () => Promise<T>): Promise<T> {
  const now = asked.get(question);
  if (now === undefined) return begin(question, ask);
  const after = (): Promise<T> => begin(question, ask);
  return (now.next ??= now.going.then(after, after)) as Promise<T>;
}
