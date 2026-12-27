/**
 * When a session is looked back over (`reflect.ts`): once it has been quiet for ten minutes, on the host's beat; and
 * after a start, those of the last week that gained something since they were looked at, the latest first and a few in
 * all, so a home full of sessions is not gone through at once. One at a time, never one at work: a session that goes on
 * while it is looked at stops the look. A model that did not answer is asked again a day later. Off when the person
 * says so (`settings.json`), and when that file cannot be read.
 */

import { statSync } from 'node:fs';

import { listSessions, readSettings, sessionFolder, type History, type Home } from '@sccode/home/store';
import type { Cost, Model } from '@sccode/kernel';

import { dayIn } from './digest.ts';
import { failingOf, reflect, reviewsOf } from './reflect.ts';
import type { Session, SessionEvent } from './session.ts';
import { noteSpent } from './usage.ts';

export const QUIET_MS = 10 * 60_000;
const RETRY_MS = 24 * 60 * 60_000;
const LOOK_BACK_MS = 7 * 24 * 60 * 60_000;
/** Of the sessions found unlooked at when the host starts. */
export const MOST_FOUND = 10;

export interface ReviewsSetup {
  readonly home: Home;
  readonly history: History;
  readonly now: () => Date;
  readonly timeZone: string;
  /** What reads this session's words. */
  readonly model: (session: string) => { readonly name: string; readonly model: Model; readonly window?: number } | undefined;
  readonly running: (session: string) => boolean;
  readonly isMember: (session: string) => boolean;
  /** Notes were kept, or that none can be (`failingOf`) is so now, or no more. */
  readonly kept: () => void;
}

export interface Reviews {
  heard(session: Session, event: SessionEvent): void;
  beat(now: Date): Promise<void>;
  /** The person turned it off: the look under way keeps nothing, and its session is looked at when it is on again. */
  off(): void;
  close(): Promise<void>;
}

/** Whether notes are kept by itself; not when the settings cannot be read. */
export function keepsByItself(home: Home): boolean {
  try {
    return readSettings(home).memory?.keep !== false;
  } catch {
    return false;
  }
}

export function openReviews(setup: ReviewsSetup): Reviews {
  const { home } = setup;
  /** By session, from when it may be looked at. */
  const due = new Map<string, number>();
  const today = (at: Date): string => dayIn(setup.timeZone, at);
  let found = false;
  let looking: { readonly session: string; readonly stop: AbortController; readonly done: Promise<void> } | undefined;

  /** Those of the last week that gained something since. */
  const find = (now: number): void => {
    const known = reviewsOf(home);
    const grown = listSessions(home).flatMap((id) => {
      // One deleted since the list was made is passed over.
      const { size, mtimeMs } = statSync(sessionFolder(home, id).records, { throwIfNoEntry: false }) ?? { size: 0, mtimeMs: 0 };
      const last = known.get(id);
      return mtimeMs < now - LOOK_BACK_MS || last?.read === size ? [] : [{ id, mtimeMs, failedAt: last?.failedAt }];
    });
    let left = MOST_FOUND;
    for (const { id, mtimeMs, failedAt } of grown.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
      if (left === 0) break;
      if (due.has(id) || setup.isMember(id)) continue;
      left -= 1;
      // Those quiet long enough are due alike, and so gone through in this order.
      due.set(id, Math.max(now, failedAt === undefined ? mtimeMs + QUIET_MS : Date.parse(failedAt) + RETRY_MS));
    }
  };

  const look = async (session: string, signal: AbortSignal): Promise<void> => {
    const chosen = setup.model(session);
    // No model set up: nothing is tried, and the session waits for one.
    if (chosen === undefined) return;
    due.delete(session);
    const spent = (cost: Cost, project: string): void => noteSpent(home, { day: today(setup.now()), what: 'review', model: chosen.name, project, cost });
    const before = failingOf(home)?.why;
    const outcome = await reflect({ home, history: setup.history, now: setup.now, today, signal, spent, model: chosen.model, ...(chosen.window === undefined ? {} : { window: chosen.window }) }, session).finally(() => {
      if (failingOf(home)?.why !== before) setup.kept();
    });
    if (outcome === undefined) return;
    if (outcome.failed !== undefined) due.set(session, setup.now().getTime() + RETRY_MS);
    else if (outcome.kept.length > 0) setup.kept();
  };

  return {
    heard(session, event) {
      if (event.kind !== 'turn') return;
      if (!event.running) {
        due.set(session.id, setup.now().getTime() + QUIET_MS);
        return;
      }
      due.delete(session.id);
      if (looking?.session === session.id) looking.stop.abort();
    },
    async beat(now) {
      if (looking !== undefined || !keepsByItself(home)) return;
      if (!found) {
        found = true;
        find(now.getTime());
      }
      const next = [...due].filter(([id, at]) => at <= now.getTime() && !setup.running(id)).sort((a, b) => a[1] - b[1])[0];
      if (next === undefined) return;
      const stop = new AbortController();
      const done = look(next[0], stop.signal).catch(() => {
        // Its record cannot be read, or its notes not written: not tried again until it goes on.
        due.delete(next[0]);
      });
      looking = { session: next[0], stop, done };
      await done;
      looking = undefined;
    },
    off() {
      if (looking === undefined) return;
      looking.stop.abort();
      if (!setup.running(looking.session)) due.set(looking.session, setup.now().getTime());
    },
    async close() {
      looking?.stop.abort();
      await looking?.done;
    },
  };
}
