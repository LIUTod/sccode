/**
 * What of another app is chosen to be brought in (`bringing.ts`). To begin with all of a kind is chosen, of the
 * conversations those of the last thirty days; by a choice made by hand, just those.
 */

import type { ImportEntry, ImportOffer, ImportSource, Response } from '@sccode/session/protocol';

export const KINDS = ['sessions', 'connections', 'services', 'skills', 'schedules', 'grown'] as const;
export type Kind = (typeof KINDS)[number];
export type Setup = Extract<Response, { setup: unknown }>['setup'];
export type Item = Setup['connections'][number] | (ImportOffer & { readonly every?: undefined });

/** One thing of a kind. */
export interface Thing {
  readonly key: string;
  readonly name: string;
  /** `there`: here already; `cannot`: there is no place for it here. */
  readonly state: 'new' | 'there' | 'cannot';
  readonly entry?: ImportEntry;
  readonly item?: Item;
  /** How many it stands for, brought in as one: notes and skills. */
  readonly counts?: number;
}
/** What an app has of a kind; `why`: it could not be read. */
export interface Has {
  readonly things: readonly Thing[];
  readonly why?: string;
  /** Files that could not be read, and older ones that were not looked at. */
  readonly unread?: number;
  readonly older?: number;
}
export type Holds = Readonly<Partial<Record<Kind, Has>>>;

/** Whether an app has something that is not here yet, as far as is known before its conversations are read. */
export const hasNew = ({ empty, services, skills }: ImportSource): boolean => empty !== true || (services?.new ?? 0) + (skills?.new ?? 0) > 0;

export interface Choice {
  /** Kinds left out as a whole. */
  readonly off: ReadonlySet<Kind>;
  /** Conversations of any age, not only the late ones. */
  readonly ever: boolean;
  /** Chosen one by one. */
  readonly own: Readonly<Partial<Record<Kind, ReadonlySet<string>>>>;
}
export const FIRST: Choice = { off: new Set(), ever: false, own: {} };

const LATE_MS = 30 * 24 * 3600_000;
export const countOf = (things: readonly Thing[]): number => things.reduce((sum, one) => sum + (one.counts ?? 1), 0);
export const canCome = (things: readonly Thing[]): readonly Thing[] => things.filter((one) => one.state === 'new');

/** Those of a kind that come when it is said to begin. */
export function chosenOf(kind: Kind, things: readonly Thing[], choice: Choice, now: number): readonly Thing[] {
  if (choice.off.has(kind)) return [];
  const [can, own] = [canCome(things), choice.own[kind]];
  if (own !== undefined) return can.filter(({ key }) => own.has(key));
  return kind !== 'sessions' || choice.ever ? can : can.filter(({ entry }) => now - Date.parse(entry!.updated) < LATE_MS);
}
/** Whether a kind is chosen: all that is asked for, a part of it by hand, or none. */
export function standsOf(kind: Kind, things: readonly Thing[], choice: Choice, now: number): boolean | 'mixed' {
  const n = chosenOf(kind, things, choice, now).length;
  return n === 0 ? false : choice.own[kind] === undefined || n === canCome(things).length ? true : 'mixed';
}
/** A press on a kind: all of it, or none. */
export function pressed(kind: Kind, things: readonly Thing[], choice: Choice, now: number): Choice {
  const off = new Set(choice.off);
  const { [kind]: _own, ...own } = choice.own;
  if (standsOf(kind, things, choice, now) === true) return { ...choice, off: off.add(kind) };
  off.delete(kind);
  // Nothing late among them: chosen, it is all of them.
  const next = { ...choice, off, own };
  return kind === 'sessions' && chosenOf(kind, things, next, now).length === 0 ? { ...next, ever: true } : next;
}
/** One of a kind pressed: from here on they are chosen by hand. */
export function pressedOne(kind: Kind, things: readonly Thing[], choice: Choice, key: string, now: number): Choice {
  const ids = new Set(chosenOf(kind, things, choice, now).map((one) => one.key));
  if (!ids.delete(key)) ids.add(key);
  return chosenAs(kind, choice, ids);
}
export function chosenAs(kind: Kind, choice: Choice, ids: ReadonlySet<string>): Choice {
  const off = new Set(choice.off);
  off.delete(kind);
  return { ...choice, off, own: { ...choice.own, [kind]: ids } };
}
/** The conversations of the last thirty days, or all. */
export function ranged(choice: Choice, ever: boolean): Choice {
  const off = new Set(choice.off);
  off.delete('sessions');
  const { sessions: _own, ...own } = choice.own;
  return { off, ever, own };
}

/** What is said to come now: by kind, in the order it is brought in, the conversations last, as they take the longest. */
export interface Pick {
  readonly kind: Kind;
  readonly things: readonly Thing[];
}
export const picksOf = (holds: Holds, choice: Choice, now: number): readonly Pick[] =>
  [...KINDS.slice(1), KINDS[0]].map((kind) => ({ kind, things: chosenOf(kind, holds[kind]?.things ?? [], choice, now) })).filter(({ things }) => things.length > 0);
export const howMany = (picks: readonly Pick[]): number => picks.reduce((sum, one) => sum + countOf(one.things), 0);

/** Brought in, and nothing new there since. */
export const thingOf = (entry: ImportEntry): Thing => ({ key: entry.source, name: entry.title, state: entry.session !== undefined && entry.since !== true ? 'there' : 'new', entry });
