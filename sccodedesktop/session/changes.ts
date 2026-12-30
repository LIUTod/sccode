/**
 * What a session changed: each turn's files with their lines, whoever changed them — the hands, a
 * command, a member — and the session as a whole, from its first moment to now. Read from the snapshots around the
 * turns, of the project and of the folders beside it; what they leave out (ignored files, files outside) from what the hands recorded.
 *
 * It is worked out when asked for, never by the turn itself, and beside the snapshots turns take, so no turn waits for
 * it. What a turn changed does not change any more: it is worked out once.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Change, Line } from '@sccode/home/format';
import { holderOf } from '@sccode/home/within';

import { byHandIn, sameContent } from './byhand.ts';
import { saidAt, stands } from './folders.ts';
import { countOf, lineDiff } from './linediff.ts';
import type { Session } from './session.ts';
import { mostOf, SIDE_BYTES, sideOf, type FileSide } from './fileside.ts';
import { shared, takenIn, type Differs, type Snapshots, type Taken } from './snapshot.ts';
import { changedByAll, standsAt, turnsBetween } from './undo.ts';

/** A file that was changed. `before`, `after`: what to ask its two sides by (`side`); absent: it did not exist. */
export interface FileChange extends Differs {
  /** For the session as a whole: the turns that changed it; none when it was changed outside of them. */
  readonly turns?: readonly number[];
}

export interface Changed {
  /** In the order of their paths, at most `MOST_FILES`. */
  readonly files: readonly FileChange[];
  /** All of them, and all their lines. */
  readonly count: number;
  readonly added: number;
  readonly removed: number;
  /** Why this may not be everything: there were no snapshots, so only what the hands recorded is known. */
  readonly why?: string;
  /** Folders beside the project of which there are not both snapshots: what commands changed there is not known. */
  readonly unseen?: readonly string[];
}

export interface TurnChanged extends Changed {
  readonly turn: number;
}

/** How many files of one change a face is given; the rest are counted. */
export const MOST_FILES = 2000;
/** What changes are read from: a session, or a member's record, which its lead holds. */
export type ChangesOf = Pick<Session, 'folder' | 'lines' | 'snapshots' | 'running'> & Partial<Pick<Session, 'elsewhere'>>;

export interface Changes {
  turns(turns: readonly number[]): Promise<TurnChanged[]>;
  /** From the session's first moment to now, files changed by hand included. */
  all(): Promise<Changed>;
  /** The contents `before` or `after` of a change stand for. */
  side(ref: string, path: string): Promise<FileSide>;
}

/** Why what a turn changed may not be all, where the project lies on a server. */
export const ON_SERVER = 'the project is on a server, where no snapshots are kept';
/** The snapshots around each turn. */
export function edgesOf(lines: readonly Line[]): ReadonlyMap<number, { readonly start?: Taken; readonly end?: Taken }> {
  const edges = new Map<number, { start?: Taken; end?: Taken }>();
  for (const line of lines) if (line.kind === 'snapshot') edges.set(line.turn, { ...edges.get(line.turn), [line.edge]: takenIn(line) });
  return edges;
}

type ByMembers = readonly { readonly session?: string; readonly lines: readonly Line[] }[];
/** What the hands recorded in one turn, each file once: as it was before the first change and after the last. */
function recordedIn(lines: readonly Line[], turn: number, members: ByMembers = []): Change[] {
  const files = new Map<string, Change>();
  for (const { turn: n, change } of changedByAll(lines, members)) {
    if (n !== turn) continue;
    const had = files.get(change.path);
    files.set(change.path, had === undefined ? change : { path: change.path, ...(had.before === undefined ? {} : { before: had.before }), ...(change.after === undefined ? {} : { after: change.after }) });
  }
  return [...files.values()].filter((change) => change.before !== change.after);
}

/**
 * Every change of these turns, a file once a turn: from the turn's snapshots, and from the hands' record what those
 * leave out. `now`: stands for the end of the turn running. Without both snapshots, the hands' record alone.
 * `folder`: the session's. A file only the person changed while the turn ran is not the turn's (`byhand.ts`).
 * `unseen`: folders beside the project the snapshots of a turn do not both have, those not there now left out.
 */
export async function changesByTurn(lines: readonly Line[], snapshots: Snapshots | undefined, turns: readonly number[], options: { readonly folder: string; readonly lines: boolean; readonly renames: boolean; readonly members?: ByMembers }, now?: Taken): Promise<Map<number, { readonly files: readonly Differs[]; readonly seen: boolean; readonly unseen: readonly string[] }>> {
  const edges = edgesOf(lines);
  const beside = saidAt(lines);
  const out = new Map<number, { files: readonly Differs[]; seen: boolean; unseen: readonly string[] }>();
  const pairs: { turn: number; from: Taken; to: Taken }[] = [];
  const last = lines.findLast((line) => line.kind === 'turn-start');
  for (const turn of turns) {
    const pair = edges.get(turn);
    const to = pair?.end ?? (last?.kind === 'turn-start' && last.n === turn ? now : undefined);
    if (snapshots !== undefined && pair?.start !== undefined && to !== undefined) pairs.push({ turn, from: pair.start, to });
    else out.set(turn, { files: recordedIn(lines, turn, options.members), seen: false, unseen: [] });
  }
  if (snapshots !== undefined && pairs.length > 0) {
    const compared = await snapshots.compare(pairs, options);
    for (const [at, { turn, from, to }] of pairs.entries()) {
      const both = shared(from, to);
      const own = new Map(byHandIn(lines, turn).map((change) => [change.path, change]));
      const seen = own.size === 0 ? compared[at]! : compared[at]!.filter((file) => !(own.has(file.path) && file.from === undefined && sameContent(file.before, own.get(file.path)!.before, options.folder) && sameContent(file.after, own.get(file.path)!.after, options.folder)));
      const known = new Set(seen.map((file) => file.path));
      const others = recordedIn(lines, turn).filter((change) => !known.has(change.path));
      // Of what the hands recorded, only what no snapshot can show: the rest was changed back before the turn ended.
      const left = await snapshots.leftOut(both, others.map((change) => change.path));
      const pictured = new Set((both.also ?? []).map((one) => one.folder));
      const unseen = [...new Set([...(beside.get(turn) ?? []), ...[...(from.also ?? []), ...(to.also ?? [])].map((one) => one.folder)])].filter((path) => !pictured.has(path) && stands(path));
      out.set(turn, { files: [...seen, ...others.filter((change) => left.has(change.path))], seen: true, unseen });
    }
  }
  return out;
}

export function changesIn(session: ChangesOf): Changes {
  const known = new Map<number, Promise<TurnChanged>>();
  /** What a member's file tools kept is in its own folder, by the same names. */
  const kept = (ref: string): string => {
    const own = join(session.folder.dir, ref);
    return existsSync(own) ? own : ((session.elsewhere?.() ?? []).flatMap(({ session: id }) => (id === undefined ? [] : [join(dirname(session.folder.dir), id, ref)])).find((path) => existsSync(path)) ?? own);
  };

  /** Lines of what the hands kept, counted here: they are not in the snapshots' store. */
  const counted = (file: Differs): Differs => {
    if (file.added !== undefined || file.binary === true || [file.before, file.after].some((ref) => ref?.startsWith('git:') === true)) return file;
    const texts = [file.before, file.after].map((ref) => {
      if (ref === undefined) return '';
      if (!existsSync(kept(ref)) || statSync(kept(ref)).size > SIDE_BYTES) return undefined;
      return sideOf(readFileSync(kept(ref)), file.path).text;
    });
    if (texts[0] === undefined || texts[1] === undefined) return { ...file, binary: true };
    return { ...file, ...countOf(lineDiff(texts[0], texts[1])) };
  };
  const gathered = (files: readonly FileChange[], why: string | undefined, unseen: readonly string[] = []): Changed => {
    const all = files.map((file) => ({ ...file, ...counted(file) })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const sum = (of: 'added' | 'removed'): number => all.reduce((total, file) => total + (file[of] ?? 0), 0);
    return { files: all.slice(0, MOST_FILES), count: all.length, added: sum('added'), removed: sum('removed'), ...(why === undefined ? {} : { why }), ...(unseen.length === 0 ? {} : { unseen }) };
  };
  /** `begins`: the turn at work has none yet, and it is being taken, unless it is said why not. */
  const whyNot = (begins = false): string | undefined => (session.elsewhere !== undefined ? ON_SERVER : session.snapshots() === undefined ? 'snapshots are off for this session' : (session.snapshots()!.why() ?? (begins ? undefined : 'no snapshots were taken for it')));

  /** Turns asked for in the same moment are compared together, by one run of git. */
  let asked: { readonly turns: Set<number>; readonly answer: Promise<Map<number, TurnChanged>> } | undefined;
  const work = async (turns: readonly number[]): Promise<Map<number, TurnChanged>> => {
    const lines = session.lines();
    const running = session.running && edgesOf(lines).get(turns.at(-1) ?? 0)?.end === undefined;
    const now = running ? await session.snapshots()?.glance() : undefined;
    const found = await changesByTurn(lines, session.snapshots(), turns, { folder: session.folder.dir, lines: true, renames: true, ...((members) => (members === undefined ? {} : { members }))(session.elsewhere?.()) }, now);
    return new Map([...found].map(([turn, { files, seen, unseen }]) => [turn, { turn, ...gathered(files, seen ? undefined : whyNot(running && turn === turns.at(-1)), unseen) }]));
  };
  const one = (turn: number): Promise<TurnChanged> => {
    if (asked === undefined) {
      const turns = new Set<number>();
      asked = {
        turns,
        answer: Promise.resolve().then(() => {
          asked = undefined;
          return work([...turns].sort((a, b) => a - b));
        }),
      };
    }
    asked.turns.add(turn);
    const answer = asked.answer.then((found) => found.get(turn)!);
    const edges = edgesOf(session.lines()).get(turn);
    const over = edges?.end !== undefined || !session.running;
    // Over and pictured: it will not change any more. One that failed is tried again.
    if (over && session.elsewhere === undefined) {
      known.set(turn, answer);
      answer.catch(() => known.delete(turn));
    }
    return answer;
  };

  /** The last look at the whole, by the state of the project it was made of. */
  let whole: { readonly key: string; readonly changed: Promise<Changed> } | undefined;

  const turnsOf = (turns: readonly number[]): Promise<TurnChanged[]> => Promise.all(turns.map((turn) => known.get(turn) ?? one(turn)));

  return {
    turns: turnsOf,
    async all() {
      const lines = session.lines();
      const snapshots = session.snapshots();
      const branch = turnsBetween(lines, standsAt(lines), 0).sort((a, b) => a - b);
      const first = lines.find((line) => line.kind === 'snapshot');
      const now = first === undefined ? undefined : await snapshots?.glance();
      const key = [now?.tree, ...(now?.also ?? []).map((one) => `${one.folder} ${one.tree}`), lines.at(-1)?.line, ...(session.elsewhere?.() ?? []).map((member) => member.lines.length)].join('\n');
      if (whole?.key === key) return whole.changed;
      const changed = (async (): Promise<Changed> => {
        const each = await turnsOf(branch);
        const by = (path: string): number[] => each.flatMap((turn) => (turn.files.some((file) => file.path === path) ? [turn.turn] : []));
        if (snapshots === undefined || first?.kind !== 'snapshot' || now === undefined) return gathered(together(each).map((file) => ({ ...file, turns: by(file.path) })), whyNot(session.running && first === undefined));
        // Each folder beside the project from when it was first seen: what is in it from before is not the session's.
        const firsts = new Map<string, NonNullable<Taken['also']>[number]>();
        for (const line of lines) if (line.kind === 'snapshot') for (const one of line.also ?? []) if (!firsts.has(one.folder)) firsts.set(one.folder, one);
        const [files] = await snapshots.compare([{ from: { ...takenIn(first), also: [...firsts.values()] }, to: now }], { lines: true, renames: true });
        const seen = new Set(files!.map((file) => file.path));
        /** In a folder not worked in now: as the turns left it. */
        const elsewhere = (path: string): boolean => {
          const holder = holderOf(path, [...firsts.keys()]);
          return holder !== undefined && now.also?.some((one) => one.folder === holder) !== true;
        };
        const others = together(each).filter((file) => !seen.has(file.path) && (elsewhere(file.path) || ![file.before, file.after].some((ref) => ref?.startsWith('git:') === true)));
        return gathered([...files!, ...others].map((file) => ({ ...file, turns: by(file.path) })), undefined, [...new Set(each.flatMap((turn) => turn.unseen ?? []))]);
      })();
      whole = { key, changed };
      changed.catch(() => (whole = undefined));
      return changed;
    },
    async side(ref, path) {
      if (/^git:[0-9a-f]{40,64}(\+x|\+link)?$/.test(ref)) {
        const snapshots = session.snapshots();
        if (snapshots === undefined) throw new Error('this session has no snapshots');
        const bytes = await snapshots.size(ref);
        if (bytes > mostOf(path)) return { bytes, big: true };
        return sideOf(await snapshots.content(ref), path);
      }
      if (!/^files\/[0-9a-f]{64}(\.[a-z0-9]+)?$/.test(ref) || !existsSync(kept(ref))) throw new Error(`${ref} is not something a change names`);
      return sideOf(readFileSync(kept(ref)), path);
    },
  };
}

/** The same files over several turns, once each: as before the first change and after the last. */
function together(turns: readonly Changed[]): Differs[] {
  const files = new Map<string, Differs>();
  for (const turn of turns)
    for (const file of turn.files) {
      const had = files.get(file.path);
      files.set(file.path, had === undefined ? file : { path: file.path, ...(had.before === undefined ? {} : { before: had.before }), ...(file.after === undefined ? {} : { after: file.after }) });
    }
  return [...files.values()].filter((file) => file.before !== file.after);
}
