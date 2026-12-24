/**
 * What the host kept by itself after a session went quiet (`session/reflect.ts`), told once: in the first session opened
 * after, until something is said in it. Pure; the line itself is `noted.tsx`.
 */

import type { NotedReview } from '@sccode/session/protocol';

export type NotedNote = NotedReview['notes'][number] & { readonly session: string; readonly title?: string };
interface Shown {
  readonly reviews: readonly NotedReview[];
  /** How many turns the session had when they were told: with one more it has gone on. */
  readonly turns: number;
}
export interface Told {
  /** Kept, and not told yet. */
  readonly fresh: readonly NotedReview[];
  /** By the session they were told in. */
  readonly shown: Readonly<Record<string, Shown | undefined>>;
}

/** What is older is no news: it is in the notes and in the record of changes. */
const NEWS_MS = 7 * 24 * 60 * 60_000;

/** From when what was kept is asked for; `told`: up to when it was told, as it was kept for the next start. */
export function sinceOf(told: string | null, now: Date): string {
  const week = new Date(now.getTime() - NEWS_MS).toISOString();
  return told !== null && !Number.isNaN(Date.parse(told)) && told > week ? told : week;
}

export const stands = (shown: Shown | undefined, turns: number): boolean => shown?.turns === turns;

/** What there is to tell, told in `session`; `told`: up to when. Undefined when there is nothing. */
export function taken(state: Told, session: string, turns: number): { readonly now: Told; readonly told: string } | undefined {
  const last = state.fresh.at(-1);
  if (last === undefined) return undefined;
  const had = state.shown[session];
  const reviews = [...(stands(had, turns) ? had!.reviews : []), ...state.fresh];
  return { now: { fresh: [], shown: { ...state.shown, [session]: { reviews, turns } } }, told: last.at };
}

export const notesOf = (reviews: readonly NotedReview[]): NotedNote[] => reviews.flatMap(({ session, title, notes }) => notes.map((note) => ({ ...note, session, ...(title === undefined ? {} : { title }) })));
