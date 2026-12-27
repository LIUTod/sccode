/**
 * What holds for the scheduled tasks together (`settings.json`, `schedules`): all of them paused at once, and how many
 * tokens their runs may spend in a day of the person's. What was spent is read from the sessions' own records, so there
 * is no second book to keep right: the turns no one began of the runs made at their times, their members' work counted
 * in. A run by hand is the person's own, and so is what they go on with in a run's session.
 */

import { existsSync, statSync } from 'node:fs';

import { tokensOf, type Line } from '@sccode/home/format';
import { readRecord, readRuns, readSettings, sessionFolder, type Home, type HomeSettings } from '@sccode/home/store';

import { dayStart } from './clock.ts';
import type { Session } from './session.ts';
import type { TurnView } from './transcript.ts';

type Settings = NonNullable<HomeSettings['schedules']>;

/** As the window is told: since when all are paused, the limit, what was spent of it today. */
export interface Together {
  readonly paused?: string;
  readonly cap?: number;
  readonly spent: number;
  /** The settings cannot be read: nothing runs by itself until they can. */
  readonly problem?: string;
}

export interface Allowance {
  settings(): Settings;
  view(): Together;
  /** Whether nothing is to run by itself now: all paused, or the settings that would say so cannot be read. */
  held(): boolean;
  /** The limit, once it is reached; undefined while something is left, or without one. */
  reached(): number | undefined;
  /** Whether a session is a run made at its time: what no one began in it counts. */
  counts(session: string): boolean;
}

/** Why a time was not run, kept with the schedule (`missed`). */
export const PAUSED_THEN = 'all schedules were paused then';
export const spentThen = (cap: number): string => `the daily limit for scheduled tasks (${String(cap)} tokens) is spent`;
/** Said in the record of a run it ended, to the model and to whoever reads it. */
export const endedBy = (cap: number): string => `The daily limit for scheduled tasks (${String(cap)} tokens, set by the person) is spent; this run ends here.`;
/** Whether that is what ended a turn, not a budget of its own. */
export const capped = (turn: TurnView): boolean =>
  turn.state === 'budget' && turn.items.some((item) => item.kind === 'words' && item.who === 'app' && item.parts.some((part) => part.type === 'text' && /^The daily limit for scheduled tasks \(\d+ tokens, set by the person\) is spent;/.test(part.text)));

/** A run may go on past midnight: runs begun so long before today are still looked at. */
const BEFORE_MS = 48 * 3600 * 1000;

interface Spending {
  readonly size: number;
  readonly asked: readonly { readonly at: string; readonly tokens: number }[];
  /** When the person first began a turn in it. */
  readonly person?: string;
  readonly members: readonly string[];
}
const spendingOf = (lines: readonly Line[], size: number): Spending => {
  const person = lines.find((line) => line.kind === 'turn-start' && line.by === 'person')?.at;
  return {
    size,
    asked: lines.flatMap((line) => (line.kind === 'model' ? [{ at: line.at, tokens: tokensOf(line) }] : [])),
    ...(person === undefined ? {} : { person }),
    members: lines.flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : [])),
  };
};

export function openAllowance(setup: { readonly home: Home; readonly zone: string; readonly now: () => Date; readonly live: (id: string) => Session | undefined }): Allowance {
  const { home } = setup;
  /** Records of sessions closed, read once for each size they have: they only grow. */
  const read = new Map<string, Spending>();
  const closed = (id: string): Spending => {
    const { records } = sessionFolder(home, id);
    const size = existsSync(records) ? statSync(records).size : 0;
    const had = read.get(id);
    if (had?.size === size) return had;
    try {
      const found = spendingOf(size === 0 ? [] : readRecord(sessionFolder(home, id)).lines, size);
      read.set(id, found);
      return found;
    } catch {
      // Cannot be read now: what was read of it before counts.
      return had ?? spendingOf([], 0);
    }
  };
  const today = (): Date => dayStart(setup.now(), setup.zone);
  const runsSince = (since: Date): string[] => [...new Set(readRuns(home, { since: since.toISOString() }).flatMap((run) => (run.session === undefined || run.due === undefined ? [] : [run.session])))];

  const spent = (): number => {
    const from = today();
    const ids = runsSince(new Date(from.getTime() - BEFORE_MS));
    const looked = new Set<string>();
    let total = 0;
    for (const id of ids) {
      const session = setup.live(id);
      const its = session === undefined ? closed(id) : spendingOf(session.lines(), 0);
      const add = (asked: Spending['asked']): void => {
        for (const one of asked) if (one.at >= from.toISOString() && (its.person === undefined || one.at < its.person)) total += one.tokens;
      };
      add(its.asked);
      looked.add(id);
      // One still at work is in no result yet: the session at work knows it.
      for (const member of new Set([...its.members, ...(session?.members() ?? []).map((one) => one.session)])) {
        const lines = session?.at(member)?.lines();
        add((lines === undefined ? closed(member) : spendingOf(lines, 0)).asked);
        looked.add(member);
      }
    }
    for (const id of read.keys()) if (!looked.has(id)) read.delete(id);
    return total;
  };

  const settings = (): Settings => readSettings(home).schedules ?? {};
  return {
    settings,
    view() {
      try {
        const { paused, cap } = settings();
        return { ...(paused === undefined ? {} : { paused }), ...(cap === undefined ? {} : { cap }), spent: spent() };
      } catch (error) {
        return { spent: spent(), problem: error instanceof Error ? error.message : String(error) };
      }
    },
    held() {
      try {
        return settings().paused !== undefined;
      } catch {
        return true;
      }
    },
    reached() {
      let cap: number | undefined;
      try {
        cap = settings().cap;
      } catch {
        // A run under way has its own budget; the next one is not begun (`held`).
        return undefined;
      }
      return cap !== undefined && spent() >= cap ? cap : undefined;
    },
    counts: (session) => runsSince(new Date(today().getTime() - BEFORE_MS)).includes(session),
  };
}
