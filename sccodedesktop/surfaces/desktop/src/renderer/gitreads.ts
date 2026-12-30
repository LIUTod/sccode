/**
 * When repositories are asked how they stand (`gitstates.ts`): the one looked at at once, however slow it is; those of a
 * list one after another, and of these one that is slow to say is let alone for a while, unless something was done to it
 * here. What was asked for meanwhile is read when that is over, once. Nothing is read that nobody wants any more.
 */

/** One that takes longer than this rests for as many times what it took. */
const SLOW_MS = 400;
const RESTS = 8;

/** `ask` reads one and tells what it says (`passing`: it is one of a list); `moves` is another value after each act of the window on it. */
export function reads(ask: (path: string, passing: boolean) => Promise<void>, moves: (path: string) => unknown): { one(path: string): Promise<void>; each(paths: readonly string[], wanted: () => boolean): Promise<void> } {
  const began = new Map<string, number>();
  const rests = new Map<string, { readonly until: number; readonly moves: unknown }>();
  /** Asked for while they rest, and by whom. */
  const owed = new Map<string, Set<() => boolean>>();
  const one = async (path: string, passing = false): Promise<void> => {
    const [from, stood] = [performance.now(), moves(path)];
    began.set(path, from);
    await ask(path, passing);
    const took = performance.now() - from;
    if (took > SLOW_MS) rests.set(path, { until: performance.now() + took * RESTS, moves: stood });
    else rests.delete(path);
  };
  const restsFor = (path: string): number => {
    const its = rests.get(path);
    return its === undefined || its.moves !== moves(path) ? 0 : its.until - performance.now();
  };
  const later = (path: string, wanted: () => boolean, ms: number): void => {
    const by = owed.get(path);
    if (by !== undefined) return void by.add(wanted);
    const its = new Set([wanted]);
    owed.set(path, its);
    setTimeout(() => {
      owed.delete(path);
      void each([path], () => [...its].some((still) => still()));
    }, ms);
  };
  let going: Promise<void> = Promise.resolve();
  const each = (paths: readonly string[], wanted: () => boolean): Promise<void> => {
    const asked = performance.now();
    const read = async (): Promise<void> => {
      for (const path of paths) {
        if (!wanted()) return;
        // Read by itself since: what it says is new enough.
        if ((began.get(path) ?? -1) >= asked) continue;
        const rest = restsFor(path);
        if (rest > 0) later(path, wanted, rest);
        else await one(path, true);
      }
    };
    // One that went wrong does not keep the next from being read.
    going = going.then(read, read);
    return going;
  };
  return { one, each };
}
