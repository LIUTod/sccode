/**
 * The service's log: in the home's `derived/`, a file a day, seven days kept. The service writes
 * in it; so does what starts the service, which alone knows how it ended when it could not say so itself.
 */

import { appendFileSync, mkdirSync, openSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const DAYS = 7;
const folder = (home: string): string => join(home, 'derived');
const today = (home: string, now: Date): string => join(folder(home), `service-${now.toISOString().slice(0, 10)}.log`);

export function logLine(home: string, line: string, now = new Date()): void {
  try {
    appendFileSync(today(home, now), `${now.toISOString()} ${line}\n`);
  } catch {
    // A log that cannot be written is not a reason to stop.
  }
}

/** Those of more than seven days ago are removed; one held open by another program (Windows) is left for the next time. */
export function dropOldLogs(home: string, now = new Date()): void {
  const day = Date.parse(now.toISOString().slice(0, 10));
  for (const name of readdirSync(folder(home))) {
    const of = /^service-(\d{4}-\d{2}-\d{2})\.log$/.exec(name)?.[1];
    if (of === undefined || day - Date.parse(of) <= DAYS * 86_400_000) continue;
    try {
      rmSync(join(folder(home), name), { force: true });
    } catch {
      // Left.
    }
  }
}

/** Today's log, opened to be given to a program as its standard error; nothing when it cannot be. */
export function openLog(home: string): number | undefined {
  try {
    mkdirSync(folder(home), { recursive: true });
    return openSync(today(home, new Date()), 'a');
  } catch {
    return undefined;
  }
}
