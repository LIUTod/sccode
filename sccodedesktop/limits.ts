/**
 * How long at most before a test, or something waited for in one, counts as hanging. On Windows starting a program takes
 * ten times as long as elsewhere, and a turn of a session starts two dozen (git, for its snapshots and the history); a
 * computer lent by a test farm may stand still for half a minute in the middle. What hangs still fails there, only
 * later. How fast something has to be is said by the check that measures it, never here.
 */

const PATIENT = process.platform === 'win32' || process.env['CI'] === 'true';
/** `there`: on such a computer; `here`: on any other. */
export const patience = (there: number, here: number): number => (PATIENT ? there : here);

export const LIMIT_MS = patience(60_000, 15_000);
/** For a test that takes longer than others do: never less than what any has. */
export const atLeast = (ms: number): number => Math.max(LIMIT_MS, ms);

/**
 * Waits for something to be so. It never comes to be: the check fails here, and says what was waited for; what is expected
 * next would only say what was not. By the clock, not by how often it looked: a timer of 10 ms takes 16 on Windows.
 */
export async function until(is: () => boolean | Promise<boolean>, ms = patience(25_000, 5000)): Promise<true> {
  for (const end = Date.now() + ms; ; ) {
    if (await is()) return true;
    if (Date.now() >= end) {
      const never = new Error(`waited ${String(ms)} ms for what never came to be: ${String(is).replace(/\s+/g, ' ')}`);
      // Told of where it was waited, not here.
      Error.captureStackTrace(never, until);
      throw never;
    }
    await new Promise((wait) => setTimeout(wait, 10));
  }
}
