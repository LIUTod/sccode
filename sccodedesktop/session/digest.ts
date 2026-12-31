/**
 * What each session's record comes to, for lists and sums: its project, first words, turns, how the last one ended,
 * its goal, tokens by day and by model. Derived from the record alone and kept (`derived/digests.jsonl`), so a home of
 * thousands of sessions is listed and summed without reading them again: a record is only appended to, so a digest is
 * brought up to date from the bytes added since. Delete the file and it is made again.
 */

import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync, type Stats } from 'node:fs';
import { join } from 'node:path';

import { paidFor, type Fact, type ModelFact, type SessionFact, type TurnBy, type TurnLeft, type TurnReason } from '@sccode/home/format';
import { readShelf, renameOver } from '@sccode/home/store';
import type { Home } from '@sccode/home/store';

import { stoodIn } from './standin.ts';
import { greets, plainLine } from './titles.ts';
import { UNANSWERED } from './transcript.ts';

/**
 * Tokens read, written, read from the cache, written to it; how many questions they were for; for how many more of
 * those nothing is known of what they used (`unsaid`), and how many are counted by length, the service having said
 * nothing (`estimated`).
 */
export type Spent = readonly [read: number, written: number, cached: number, kept: number, questions: number, unsaid?: number, estimated?: number];
/** One question more. `answered`: false when it failed, of which nothing is said. */
export function plus([read, written, cached, kept, questions, unsaid = 0, estimated = 0]: Spent, cost: Pick<ModelFact, 'in' | 'out' | 'cacheRead' | 'cacheWrite' | 'estimated' | 'before'>, answered = true): Spent {
  const all = paidFor(cost);
  const sums = [read + (all.in ?? 0), written + (all.out ?? 0), cached + (all.cacheRead ?? 0), kept + (all.cacheWrite ?? 0), questions + 1] as const;
  const unknown = unsaid + (unsaidOf(cost) && answered ? 1 : 0);
  const near = estimated + (cost.estimated === true ? 1 : 0);
  return near > 0 ? [...sums, unknown, near] : unknown > 0 ? [...sums, unknown] : sums;
}
/** Nothing was said of what a question used: unknown, which is not none. */
export const unsaidOf = (cost: Pick<ModelFact, 'in' | 'out' | 'cacheRead' | 'cacheWrite'>): boolean => cost.in === undefined && cost.out === undefined && cost.cacheRead === undefined && cost.cacheWrite === undefined;

export interface Digest {
  readonly id: string;
  readonly project: string;
  /** The project it belongs to, when it works in a copy of it. */
  readonly belongs?: string;
  readonly began: string;
  /** When the last line was written. */
  readonly updated: string;
  /** Whose member it is, and what that session calls it. A side question's (`side`): the session it was asked beside. */
  readonly lead?: { readonly session: string; readonly name: string };
  /** A side question's (`side.ts`): its record is inside that session's folder and goes where it goes. */
  readonly side?: true;
  readonly from?: { readonly session: string; readonly turn: number } | { readonly imported: string; readonly title?: string; readonly at?: string; readonly source?: string };
  /** The person's first words in it, or the first after a greeting, cut short; empty before any. */
  readonly words: string;
  /** What the agent said last in the turn it stands at, as one plain line, cut short; nothing while a turn has none. */
  readonly said?: string;
  /** The person ran a command of their own in it. */
  readonly commands?: true;
  /** The turns begun in it, and the one the conversation stands at (another after an undo). */
  readonly turns: number;
  readonly stands: number;
  readonly last?: { readonly n: number; readonly by: TurnBy; readonly state: TurnReason | 'running'; readonly left?: TurnLeft; readonly started: string; readonly ended?: string; readonly error?: string };
  /** The goal as last set (`goal.ts`). */
  readonly goal?: { readonly text: string; readonly state: string; readonly why?: string; readonly resumeAt?: string };
  /** The folders beside its project (`folders.ts`), as last said in it, and when. */
  readonly folders?: { readonly at: string; readonly paths: readonly string[] };
  /** By the person's day: turns begun, and what each model (its name in the settings) spent. */
  readonly days: Readonly<Record<string, { readonly turns: number; readonly by: Readonly<Record<string, Spent>> }>>;
  /** Deleted by the person: moved aside, or about to be, where a program still holds a file in its folder. */
  readonly aside?: true;
}

export interface Digests {
  /** One session's, up to date; undefined when there is no such session. */
  of(id: string): Digest | undefined;
  /** Every session's, by id (members too), up to date. */
  all(): readonly Digest[];
  /** Brings all of them up to date a few at a time, letting other work through between. */
  sweep(): Promise<void>;
  /** Writes them down, when any changed. */
  keep(): void;
}

/** The shape kept; another is made again rather than read. */
const VERSION = 5;
export const WORDS = 120;
const ERROR = 300;
/** How long the sweep works before it lets other work through: less than a frame. */
const SLICE_MS = 10;
/** Read at a time: a large record is not held whole. */
const PIECE = 4 << 20;
/** Where a session keeps its side questions (`side.ts`). */
const SIDES = 'sides';
/** And where the runs of tasks it had done again are (`redo.ts`). */
const REDONE = 'redone';
/** The kinds a digest takes nothing from: passed over unread when a line plainly begins with one. */
const PASSED = /^\{"kind":"(?:result|call|gate|shown|snapshot|forgot|command-end)"/;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
interface Entry {
  readonly id: string;
  /** Bytes of the record taken in, always up to the end of a line; and the file as it was then. */
  size: number;
  file: number;
  mtime: number;
  /** The model in use at that point: `<name>` of the last `set model`. */
  model?: string;
  /** The words so far are its first command's. */
  ofCommand?: true;
  readonly digest: Mutable<Digest> & { days: Record<string, { turns: number; by: Record<string, Spent> }> };
}

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

function take(entry: Entry, fact: Fact, dayOf: (at: string) => string): void {
  const { digest } = entry;
  digest.updated = fact.at;
  switch (fact.kind) {
    case 'session': {
      const { parent, from } = fact as SessionFact;
      digest.project = fact.project;
      if (fact.copy !== undefined) digest.belongs = fact.copy.of;
      digest.began = fact.at;
      if (parent !== null && parent !== undefined) digest.lead = { session: parent.session, name: parent.name ?? 'member' };
      if (from !== null && from !== undefined) digest.from = 'imported' in from ? { imported: from.imported, ...(from.title === undefined ? {} : { title: from.title }), ...(from.at === undefined ? {} : { at: from.at }), ...(from.source === undefined ? {} : { source: from.source }) } : { session: from.session, turn: from.turn };
      // One brought in is as old as what was last said in it there, until something is done in it here.
      if (from !== null && from !== undefined && 'imported' in from && typeof from.at === 'string' && !(from.at >= fact.at) && !Number.isNaN(Date.parse(from.at))) digest.updated = from.at;
      break;
    }
    case 'said':
      if (fact.who === 'agent' && fact.handoff !== true) {
        const said = plainLine((fact.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') || (fact.text ?? ''), WORDS);
        if (said !== '') digest.said = said;
      }
      if ((digest.words === '' || entry.ofCommand === true || greets(digest.words)) && fact.who === 'person') {
        // The words themselves, whether alone or with pictures and files; what they pasted in, when they typed nothing.
        const texts = (fact.parts ?? []).flatMap((part) => (part.type === 'text' ? [part] : []));
        const typed = texts.filter((part) => part.name === undefined);
        const said = fact.text ?? (typed.length > 0 ? typed : texts).map((part) => part.text).join(' ');
        const words = cut(said.slice(0, WORDS * 4).replace(/\s+/g, ' ').trim(), WORDS);
        if (digest.words !== '' && entry.ofCommand !== true && (words === '' || greets(words))) break;
        digest.words = words;
        delete entry.ofCommand;
      }
      break;
    case 'command':
      digest.commands = true;
      // Called by its first command until something is said in it.
      if (digest.words === '') {
        digest.words = cut(`!${fact.command.slice(0, WORDS * 4).replace(/\s+/g, ' ').trim()}`, WORDS);
        entry.ofCommand = true;
      }
      break;
    case 'turn-start': {
      digest.turns = Math.max(digest.turns, fact.n);
      digest.stands = fact.n;
      delete digest.said;
      digest.last = { n: fact.n, by: fact.by, state: 'running', started: fact.at };
      const day = (digest.days[dayOf(fact.at)] ??= { turns: 0, by: {} });
      day.turns += 1;
      break;
    }
    case 'turn-end':
      if (digest.last !== undefined && digest.last.n === fact.n) digest.last = { ...digest.last, state: fact.reason, ...(fact.left === undefined ? {} : { left: fact.left }), ended: fact.at, ...(fact.error === undefined ? {} : { error: cut(fact.error, ERROR) }) };
      break;
    case 'undo':
      digest.stands = fact.to;
      // What was said in the turn it stands at now is further back than what is read here.
      delete digest.said;
      break;
    case 'set':
      if (fact.what === 'model' && typeof fact.to === 'string') entry.model = fact.to.replace(/ \(.*$/, '');
      if (fact.what === 'goal') {
        const goal = fact.to as { text?: unknown; state?: unknown; why?: unknown; resumeAt?: unknown } | null;
        if (typeof goal?.text === 'string' && typeof goal.state === 'string') {
          digest.goal = { text: cut(goal.text, ERROR), state: goal.state, ...(typeof goal.why === 'string' ? { why: cut(goal.why, ERROR) } : {}), ...(typeof goal.resumeAt === 'string' ? { resumeAt: goal.resumeAt } : {}) };
        } else delete digest.goal;
      }
      if (fact.what === 'folders' && Array.isArray(fact.to)) digest.folders = { at: fact.at, paths: fact.to.filter((path) => typeof path === 'string') };
      break;
    case 'model': {
      const day = (digest.days[dayOf(fact.at)] ??= { turns: 0, by: {} });
      const name = stoodIn(fact) ?? fact.asked?.replace(/ \(.*$/, '') ?? entry.model ?? '';
      day.by[name] = plus(day.by[name] ?? [0, 0, 0, 0, 0], fact, !UNANSWERED.has(fact.finish));
      break;
    }
    default:
      break;
  }
}

/** The person's day an instant falls on; the minute last asked about is remembered, as facts come close together. */
function days(zone: string): (at: string) => string {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  let minute = '';
  let day = '';
  return (at) => {
    if (at.slice(0, 16) !== minute) {
      minute = at.slice(0, 16);
      day = format.format(new Date(at));
    }
    return day;
  };
}

/** The person's day `at` falls on in `zone`: `2026-12-17`. */
export const dayIn = (zone: string, at: Date): string => days(zone)(at.toISOString());

export function openDigests(home: Home, zone: string): Digests {
  const dayOf = days(zone);
  const kept = join(home.derived, 'digests.jsonl');
  const trash = join(home.root, 'trash');
  let entries: Map<string, Entry> | undefined;
  let changed = false;

  /** What was kept before: only of this shape, and with days of this zone. */
  const load = (): Map<string, Entry> => {
    const found = new Map<string, Entry>();
    try {
      const [first, ...rest] = readFileSync(kept, 'utf8').split('\n');
      const is = JSON.parse(first ?? '') as { v?: unknown; zone?: unknown };
      if (is.v !== VERSION || is.zone !== zone) return found;
      for (const line of rest) {
        if (line === '') continue;
        const entry = JSON.parse(line) as Entry;
        found.set(entry.id, entry);
      }
    } catch {
      // None, or not to be read: made again from the records.
      return new Map();
    }
    return found;
  };

  /** Those the person deleted, wherever their folders are by now. */
  const deleted = (): ((id: string) => boolean) => {
    try {
      const { sessions } = readShelf(home);
      return (id) => sessions[id]?.deleted !== undefined;
    } catch {
      return () => false;
    }
  };

  /**
   * Brings one up to date with its file, which is among the `moved` ones or not; undefined when there is none. One that
   * cannot be read (another account's permissions, a failing disk, a program that holds it) keeps nothing from the
   * others: it stays as far as it was read, undefined where it never was.
   */
  const catchUp = (map: Map<string, Entry>, id: string, moved: boolean, aside: boolean): Entry | undefined => {
    const path = join(moved ? trash : home.sessions, id, 'records.jsonl');
    let stat: Stats;
    try {
      stat = statSync(path);
    } catch {
      return undefined;
    }
    let entry = map.get(id);
    if (entry !== undefined && (entry.digest.aside === true) !== aside) {
      if (aside) entry.digest.aside = true;
      else delete entry.digest.aside;
      changed = true;
    }
    // Something else in its place, which on Windows has no size: not a record with nothing in it.
    if (!stat.isFile()) return entry;
    if (entry !== undefined && entry.file === stat.size && entry.mtime === stat.mtimeMs) return entry;
    let fd: number;
    try {
      fd = openSync(path, 'r');
    } catch {
      return entry;
    }
    const had = entry;
    // Shorter than what was taken in: not the record it was. Read anew.
    if (entry === undefined || stat.size < entry.size) {
      entry = { id, size: 0, file: 0, mtime: 0, digest: { id, project: '', began: '', updated: '', words: '', turns: 0, stands: 0, days: {}, ...(aside ? { aside: true as const } : {}) } };
      map.set(id, entry);
    }
    changed = true;
    try {
      let from = entry.size;
      let held = Buffer.alloc(0);
      while (from + held.length < stat.size) {
        const piece = Buffer.alloc(Math.min(PIECE, stat.size - from - held.length));
        const got = readSync(fd, piece, 0, piece.length, from + held.length);
        if (got === 0) break;
        const bytes = held.length === 0 ? piece.subarray(0, got) : Buffer.concat([held, piece.subarray(0, got)]);
        // Up to the last line that is whole: one still being written is taken when its end is there.
        const end = bytes.lastIndexOf(0x0a) + 1;
        let last = '';
        for (const line of bytes.subarray(0, end).toString('utf8').split('\n')) {
          if (line === '') continue;
          last = line;
          if (PASSED.test(line)) continue;
          try {
            const fact = JSON.parse(line) as Fact;
            if (typeof fact?.kind === 'string' && typeof fact.at === 'string') take(entry, fact, dayOf);
          } catch {
            // A broken line: passed over, as every reader does.
          }
        }
        if (PASSED.test(last)) entry.digest.updated = /"at":"([^"]+)"/.exec(last)?.[1] ?? entry.digest.updated;
        from += end;
        entry.size = from;
        held = Buffer.from(bytes.subarray(end));
      }
      entry.file = stat.size;
      entry.mtime = stat.mtimeMs;
    } catch {
      if (entry.size > 0) return entry;
      if (had === undefined) map.delete(id);
      else map.set(id, had);
      return had;
    } finally {
      closeSync(fd);
    }
    return entry;
  };

  const names = (folder: string): string[] => {
    try {
      return readdirSync(folder);
    } catch {
      return [];
    }
  };
  /** `shelf.is`: read once for all that is swept in one go. */
  function* sweeping(map: Map<string, Entry>, shelf: { is: (id: string) => boolean }): Generator<void> {
    const there = new Set<string>();
    for (const [folder, moved] of [[home.sessions, false], [trash, true]] as const) {
      for (const id of names(folder)) {
        const aside = moved || shelf.is(id);
        if (catchUp(map, id, moved, aside) !== undefined) there.add(id);
        // Its side questions keep their records inside its folder: each a digest of its own, the session's like a member's.
        for (const kind of [SIDES, REDONE]) {
          const sides = join(folder, id, kind);
          if (!existsSync(sides)) continue;
          for (const side of names(sides)) {
            const inside = join(id, kind, side);
            const entry = catchUp(map, inside, moved, aside);
            if (entry === undefined) continue;
            entry.digest.lead = { session: id, name: side };
            entry.digest.side = true;
            there.add(inside);
          }
        }
        yield;
      }
    }
    for (const id of map.keys()) {
      if (there.has(id)) continue;
      map.delete(id);
      changed = true;
    }
  }
  const loaded = (): Map<string, Entry> => (entries ??= load());
  let going: Promise<void> | undefined;

  return {
    of(id) {
      const map = loaded();
      return (catchUp(map, id, false, deleted()(id)) ?? catchUp(map, id, true, true))?.digest;
    },
    all() {
      const map = loaded();
      for (const _ of sweeping(map, { is: deleted() }));
      return [...map.values()].map((entry) => entry.digest).sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    sweep() {
      going ??= (async () => {
        const shelf = { is: deleted() };
        const work = sweeping(loaded(), shelf);
        let since = performance.now();
        while (work.next().done !== true) {
          if (performance.now() - since < SLICE_MS) continue;
          await new Promise((done) => setImmediate(done));
          since = performance.now();
          shelf.is = deleted();
        }
      })().finally(() => (going = undefined));
      return going;
    },
    keep() {
      if (!changed || entries === undefined) return;
      mkdirSync(home.derived, { recursive: true });
      const partial = `${kept}.${String(process.pid)}.partial`;
      writeFileSync(partial, `${JSON.stringify({ v: VERSION, zone })}\n${[...entries.values()].map((entry) => JSON.stringify(entry)).join('\n')}\n`);
      renameOver(partial, kept);
      changed = false;
    },
  };
}
