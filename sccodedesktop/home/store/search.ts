/**
 * Finding what was said: an index over every session's record, the person's
 * own and their members', made from the records and kept in `derived/search.db`. Deleted or broken, it is made again.
 * The model's `recall`, what a new session finds by itself, and the window's search all ask it.
 *
 * - One entry a turn, written once the turn has ended, with what the person said, what the agent answered and what its
 * tools did and printed kept apart, so a word anywhere in the turn finds it and who said it is known. A long output
 * goes in by its beginning and end. The model's thinking is not said, so it is not here.
 * - Words by script (`pieces.ts`). Of the text the index holds its pieces, and the beginning of what the person said in
 * each turn (`sessions`): a snippet is read back from the record, at the place the index keeps.
 * - Asking takes the newest that match, by who said it, and puts them in order: the person's words weigh most, then how
 * long ago. How rare a word is weighs only where not every word was found: otherwise all of them hold them all.
 * - The records are read by a thread of its own (`search-read.ts`); asking is done here, in a few milliseconds.
 *
 * It is SQLite, which Node carries (`node:sqlite`, with full-text search), so there is nothing to install.
 */

import { closeSync, existsSync, mkdirSync, openSync, readSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';

import type { Fact } from '../format/index.ts';
import type { Home } from './home.ts';
import { fold, matches, wanted, type Wanted } from './pieces.ts';
import { sessionFolder } from './records.ts';
import { broughtIn, isBroken, MAKE, saying, sqlite, type Place, type ReaderAsk, type ReaderData, type ReaderTell, type SessionRow } from './search-read.ts';

/** Who said it: the person, the agent (or the lead to its member), a tool, or a conversation brought in from elsewhere. */
export type SaidBy = 'person' | 'agent' | 'tool' | 'imported';

export interface SearchHit {
  readonly session: string;
  /** The session is a member's: whose, and what that session calls it. */
  readonly member?: { readonly lead: string; readonly name: string };
  /** What the session is called (a member's: its lead), as `titled` says. */
  readonly title: string;
  /** The person's first words in it. */
  readonly began: string;
  readonly project: string;
  /** The turn it was said in; 0 for a conversation brought in, which is there before any turn. */
  readonly turn: number;
  /** When that turn began. */
  readonly at: string;
  readonly who: SaidBy;
  /** The words around it, on one line, and where in them what was looked for stands. */
  readonly snippet: { readonly text: string; readonly marks: readonly (readonly [number, number])[] };
  /** The person has undone the turn since. */
  readonly undone?: true;
}

export interface SearchFound {
  readonly hits: readonly SearchHit[];
  /** No turn holds every word: these hold most of them. */
  readonly close?: true;
}

export interface SearchOptions {
  /** Only this project's sessions; every project's without it. Several: the paths one project had. */
  readonly project?: string | readonly string[];
  /** At most this many (20). */
  readonly limit?: number;
  /** At most this many turns of one session (5). */
  readonly perSession?: number;
  /** Leave this session out. */
  readonly except?: string;
  /** When no turn holds more than half of the words either: the closest of those that hold any. */
  readonly any?: boolean;
}

/** The turns that use the most of the words given (`like`), each with which of them it uses; how much each word weighs. */
export interface Alike {
  readonly hits: readonly (SearchHit & { readonly shared: ReadonlySet<string> })[];
  /** The rarer over all turns, the more. */
  readonly weights: ReadonlyMap<string, number>;
}

/** A session by what the person said in it. */
export interface SessionLine {
  readonly session: string;
  /** When it began. */
  readonly at: string;
  /** The beginning of their words in each turn that still stands, on one line each. */
  readonly words: readonly { readonly n: number; readonly text: string }[];
  /** The files changed in those turns, from the project's folder. */
  readonly files: readonly string[];
}

export interface Search {
  /** Reads what every record gained since it was last read. */
  refresh(): Promise<void>;
  /** Reads what one session's record gained (a turn ended), or that it is gone. */
  grown(session: string): Promise<void>;
  /** The turns that hold what was typed. */
  find(typed: string, options?: SearchOptions): SearchFound;
  /** The turns of a project's own sessions (not its members') where the person or the agent used the most of these words, whole pieces as `pieces.ts` gives them. */
  like(words: readonly string[], options: { readonly project: string | readonly string[]; readonly except?: string; readonly limit?: number }): Alike;
  /**
   * Where in one session these words stand nearest: the turn with the one thing said that holds the most of them by
   * weight, the person's words before the agent's, and which of them it holds. Not what a turn holds here and there.
   */
  nearest(words: readonly string[], session: string): Alike;
  /** A project's own sessions (not its members') in which the person said something, the earliest first. */
  sessions(options: { readonly project: string | readonly string[]; readonly except?: string }): readonly SessionLine[];
  /** Whether records are being read now, and how many of how many are; `problem`: why there is no index. */
  state(): { readonly reading: boolean; readonly read: number; readonly of: number; readonly problem?: string };
  close(): Promise<void>;
}

interface TurnRow {
  readonly row: number;
  readonly session: number;
  readonly n: number;
  readonly at: string;
  readonly undone: number;
  readonly places: string;
}

const SAID_BY: Readonly<Record<Place[0], SaidBy>> = { p: 'person', a: 'agent', t: 'tool', i: 'imported' };
/** Read back in this order: the person's words are what a turn is known by. */
const ORDER: Readonly<Record<Place[0], number>> = { p: 0, a: 1, i: 2, t: 3 };
/** How much what each said weighs, and how fast it fades: of the part that fades, half is gone in two months. */
const WEIGHT: Readonly<Record<SaidBy, number>> = { person: 1, agent: 0.55, imported: 0.45, tool: 0.25 };
const LASTING = 0.35;
const HALF_DAYS = 60;
const UNDONE = 0.3;
const SNIPPET = 160;
/** For the nearest place in a session: what the agent said holds a third more of the words than what the person did before it is nearer. */
const AGENTS = 0.75;
/** How many of the newest matches are weighed against each other; enough of them, and wider ones are not looked for. */
const NEWEST = 80;
/** How long the reading thread stays with nothing to read (ms). */
const QUIET_MS = 20_000;

const phrase = (all: readonly string[], begins: boolean): string => `"${all.join(' ')}"${begins ? ' *' : ''}`;
/**
 * What is looked for, as `said` is asked for it: in some of its columns, whole or by its beginning, and in the parts of
 * names. The pieces hold only letters, digits and `_`, so nothing typed is read as anything but words.
 */
const inSaid = (one: Wanted, columns: string, wide: boolean): string => {
  const plain = `{${columns}} : ${phrase(one.pieces, one.one === true || (wide && one.begins))}`;
  const names = one.parts ?? (one.pieces.length === 1 ? one.pieces : undefined);
  return wide && names !== undefined ? `(${plain} OR names : ${phrase(names, one.begins)})` : `(${plain})`;
};
/** As `done` is asked for it: every piece, anywhere; whether they stand together is seen in the record. */
const inDone = (one: Wanted): string =>
  `(${one.pieces.map((piece, at) => phrase([piece], at === one.pieces.length - 1 && one.begins)).join(' AND ')}${one.parts === undefined ? '' : ` OR (${one.parts.map((part) => phrase([part], false)).join(' AND ')})`})`;

export interface SearchSetup {
  readonly file?: string;
  readonly now?: () => Date;
  /** What a session is called wherever it is shown: a name comes later than the record's first words, and is not in it. Empty: by those. */
  readonly titled?: (session: string) => string;
}

export function openSearch(home: Home, { file = join(home.derived, 'search.db'), now = () => new Date(), titled = () => '' }: SearchSetup = {}): Search {
  let closed = false;
  let problem: string | undefined = sqlite() === undefined ? 'this Node has no SQLite' : undefined;

  // ---------- the thread that reads

  let reader: Worker | undefined;
  let quiet: NodeJS.Timeout | undefined;
  let asks = 0;
  const waiting = new Map<number, { readonly ask: ReaderAsk; readonly done: () => void }>();
  let progress = { read: 0, of: 0 };
  let remade = 0;
  let refreshing: Promise<void> | undefined;

  const dismiss = async (): Promise<void> => {
    clearTimeout(quiet);
    const was = reader;
    reader = undefined;
    await was?.terminate();
  };
  const settleAll = (): void => {
    for (const { done } of waiting.values()) done();
    waiting.clear();
  };
  /** The index is no good: thrown away, and every record read again. Not over and over: a second time says why. */
  const makeAgain = async (why: string): Promise<void> => {
    letGo();
    await dismiss();
    remade += 1;
    if (closed) return;
    try {
      for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
    } catch {
      remade = 3;
    }
    if (remade > 2) {
      problem = why;
      settleAll();
      return;
    }
    const again = [...waiting.values()];
    waiting.clear();
    void ask(undefined).then(() => again.forEach(({ done }) => done()));
  };
  const hear = (from: Worker, what: ReaderTell): void => {
    if (from !== reader) return;
    if ('of' in what) progress = what;
    else if ('done' in what) {
      waiting.get(what.done)?.done();
      waiting.delete(what.done);
      if (waiting.size > 0) return;
      reader.unref();
      clearTimeout(quiet);
      quiet = setTimeout(() => void dismiss(), QUIET_MS);
      quiet.unref();
    } else if (what.broken) void makeAgain(what.failed);
    else {
      problem = what.failed;
      settleAll();
    }
  };
  const ask = (session: string | undefined): Promise<void> => {
    if (closed || (problem !== undefined && sqlite() === undefined)) return Promise.resolve();
    clearTimeout(quiet);
    if (reader === undefined) {
      mkdirSync(home.derived, { recursive: true });
      const started = new Worker(new URL('./search-read.ts', import.meta.url), { workerData: { sccodeSearch: { root: home.root, file } } satisfies ReaderData, name: 'sccode search' });
      reader = started;
      started.on('message', (what: ReaderTell) => hear(started, what));
      const gone = (why: string): void => {
        if (reader !== started) return;
        reader = undefined;
        problem = why;
        settleAll();
      };
      started.on('error', (error) => gone(error instanceof Error ? error.message : String(error)));
      started.on('exit', () => gone('the reading thread ended'));
    }
    // Something waits for it: the program stays for the answer.
    reader.ref();
    problem = undefined;
    const id = (asks += 1);
    const request: ReaderAsk = { ask: id, ...(session === undefined ? {} : { session }) };
    return new Promise((done) => {
      waiting.set(id, { ask: request, done });
      reader!.postMessage(request);
    });
  };

  // ---------- asking

  let db: DatabaseSync | undefined;
  let statements = new Map<string, StatementSync>();
  function letGo(): void {
    statements = new Map();
    try {
      db?.close();
    } catch {
      // Broken past closing.
    }
    db = undefined;
  }
  const sql = (text: string): StatementSync => {
    let found = statements.get(text);
    if (found === undefined) statements.set(text, (found = db!.prepare(text)));
    return found;
  };
  /** Asks the index: `otherwise` when there is none yet, or it cannot be asked; one that is broken is made again. */
  const sound = <T>(work: () => T, otherwise: T): T => {
    if (closed) return otherwise;
    try {
      if (db === undefined) {
        if (!existsSync(file)) return otherwise;
        db = new (sqlite()!.DatabaseSync)(file);
        db.exec('pragma busy_timeout = 50');
        const make = (sql('pragma user_version').get() as { user_version: number }).user_version;
        if (make !== MAKE) {
          // Not made yet (its thread is at it), or of another make: that thread says so.
          letGo();
          return otherwise;
        }
      }
      return work();
    } catch (error) {
      letGo();
      if (isBroken(error)) void makeAgain(error instanceof Error ? error.message : String(error));
      return otherwise;
    }
  };

  const sessionRow = (num: number): SessionRow => sql('select * from sessions where num = ?').get(num) as unknown as SessionRow;
  const turnRow = (row: number): TurnRow | undefined => sql('select row, session, n, at, undone, places from turns where row = ?').get(row) as TurnRow | undefined;
  const projectNums = (project: string | readonly string[]): number[] => [project].flat().flatMap((path) => (sql('select num from projects where path = ?').get(path) as { num: number } | undefined)?.num ?? []);
  const scopeOf = (nums: readonly number[]): string => `scope : (${nums.map((num) => `"p${String(num)}"`).join(' OR ')})`;
  const newest = (table: 'said' | 'done', asked: string, limit: number): number[] => (sql(`select rowid from ${table} where ${table} match ? order by rowid desc limit ?`).all(asked, limit) as { rowid: number }[]).map((one) => one.rowid);
  /** How much a word's rarity makes it weigh, over all turns. */
  const rarity = (word: string, turns: number): number => {
    const having = (sql('select doc from counts where term = ?').get(word) as { doc: number } | undefined)?.doc ?? 0;
    return Math.log(1 + (turns - having + 0.5) / (having + 0.5));
  };
  const turnsKept = (): number => (sql('select count(*) as many from turns').get() as { many: number }).many;
  const worth = (who: SaidBy, turn: TurnRow): number => {
    const days = Math.max(0, now().getTime() - Date.parse(turn.at)) / 86_400_000;
    return WEIGHT[who] * (LASTING + (1 - LASTING) * 0.5 ** (days / HALF_DAYS)) * (turn.undone === 1 ? UNDONE : 1);
  };

  /** What was said in a turn, read back from its record, until `use` has enough of it; false when its record is gone, or no longer what was read. */
  const readBack = (session: SessionRow, turn: TurnRow, use: (who: SaidBy, text: string) => boolean): boolean => {
    let fd: number | undefined;
    try {
      for (const [who, from, length] of (JSON.parse(turn.places) as Place[]).sort((a, b) => ORDER[a[0]] - ORDER[b[0]])) {
        let text: string | undefined;
        if (who === 'i') text = broughtIn(home, session.id, session.brought ?? '');
        else {
          fd ??= openSync(sessionFolder(home, session.id).records, 'r');
          const bytes = Buffer.alloc(length);
          readSync(fd, bytes, 0, length, from);
          text = saying(JSON.parse(bytes.toString('utf8')) as Fact)?.text;
        }
        if (text !== undefined && use(SAID_BY[who], text)) break;
      }
      return true;
    } catch {
      return false;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
  /** What stands of what is looked for in a text; a name's parts are inside its whole, so a text without any of the first pieces holds nothing. */
  const standing = (text: string, looked: readonly Wanted[]): ReturnType<typeof matches> => {
    const small = fold(text);
    return looked.some((one) => small.includes(one.pieces[0]!)) ? matches(text, looked) : [];
  };
  /** A turn as it is shown, by one thing said in it and what was found there. */
  const hitOf = (session: SessionRow, turn: TurnRow, { who, text, found }: { readonly who: SaidBy; readonly text: string; readonly found: ReturnType<typeof matches> }): SearchHit => {
    const lead = session.lead === null ? undefined : (sql('select * from sessions where id = ?').get(session.lead) as SessionRow | undefined);
    const began = (lead ?? session).title;
    const title = titled(session.lead ?? session.id);
    return {
      session: session.id,
      ...(session.lead === null ? {} : { member: { lead: session.lead, name: session.name ?? 'member' } }),
      title: title === '' ? began : title,
      began,
      project: (sql('select path from projects where num = ?').get(session.project) as { path: string }).path,
      turn: turn.n,
      at: turn.at,
      who,
      snippet: snippetOf(text, found),
      ...(turn.undone === 1 ? { undone: true as const } : {}),
    };
  };
  /**
   * A turn by who said the most of what was looked for, and the words around it. Undefined when its record is gone, or
   * (for `all`) when not everything looked for stands in it after all.
   */
  const shown = (session: SessionRow, turn: TurnRow, looked: readonly Wanted[], all: boolean): SearchHit | undefined => {
    let best: { who: SaidBy; text: string; found: ReturnType<typeof matches>; many: number } | undefined;
    const met = new Set<number>();
    const read = readBack(session, turn, (who, text) => {
      const found = standing(text, looked);
      for (const one of found) met.add(one.of);
      const many = new Set(found.map((one) => one.of)).size;
      if (many > (best?.many ?? 0)) best = { who, text, found, many };
      return best?.many === looked.length;
    });
    return !read || best === undefined || (all && met.size < looked.length) ? undefined : hitOf(session, turn, best);
  };

  return {
    refresh() {
      refreshing ??= ask(undefined).finally(() => {
        refreshing = undefined;
      });
      return refreshing;
    },
    grown: (session) => ask(session),
    find(typed, { project, limit = 20, perSession = 5, except, any = false } = {}) {
      const looked = wanted(typed);
      if (looked.length === 0) return { hits: [] };
      return sound<SearchFound>(() => {
        const nums = project === undefined ? undefined : projectNums(project);
        if (nums?.length === 0) return { hits: [] };
        const saidIn = nums === undefined ? '' : `${scopeOf(nums)} AND `;
        const doneIn = nums === undefined ? '' : `(${nums.map((num) => `"__p${String(num)}__"`).join(' OR ')}) AND `;
        const ranked = new Map<number, { readonly turn: TurnRow; readonly worth: number }>();
        const add = (table: 'said' | 'done', who: SaidBy, asked: string, most = NEWEST): void => {
          if (ranked.size >= NEWEST) return;
          for (const row of newest(table, asked, most)) {
            const turn = ranked.has(row) ? undefined : turnRow(row);
            if (turn !== undefined) ranked.set(row, { turn, worth: worth(who, turn) });
          }
        };
        const said = (columns: string, wide: boolean): string => saidIn + looked.map((one) => inSaid(one, columns, wide)).join(' AND ');
        // From the narrowest: the person said it all, then they and the agent did, then a tool; whole words before
        // beginnings and parts of names. Enough found, and the wider are not looked for.
        add('said', 'person', said('person', false));
        add('said', 'person', said('person', true));
        add('said', 'agent', said('person agent', false));
        add('said', 'agent', said('person agent', true));
        // Whether pieces stand together there is seen only in the record: fewer are looked at.
        add('done', 'tool', doneIn + looked.map(inDone).join(' AND '), NEWEST / 2);
        const close = ranked.size === 0 && looked.length > 1;
        if (close) {
          // No turn holds them all: those that hold more than half (any, when asked for), by how rare what they hold is.
          const turns = turnsKept();
          const sums = new Map<number, { many: number; sum: number }>();
          for (const one of looked) {
            const weight = Math.max(...one.pieces.map((piece) => rarity(piece, turns)));
            const rows = new Set([...newest('said', saidIn + inSaid(one, 'person agent', one.pieces.at(-1)!.length > 3), NEWEST * 8), ...newest('done', doneIn + inDone({ ...one, begins: false }), NEWEST * 8)]);
            for (const row of rows) {
              const had = sums.get(row) ?? { many: 0, sum: 0 };
              sums.set(row, { many: had.many + 1, sum: had.sum + weight });
            }
          }
          const most = [...sums].filter(([, { many }]) => many * 2 > looked.length);
          for (const [row, { sum }] of (most.length === 0 && any ? [...sums] : most).sort((a, b) => b[1].sum - a[1].sum || b[0] - a[0]).slice(0, NEWEST)) {
            const turn = turnRow(row);
            if (turn !== undefined) ranked.set(row, { turn, worth: sum * worth('agent', turn) });
          }
        }
        const hits: SearchHit[] = [];
        const took = new Map<string, number>();
        for (const { turn } of [...ranked.values()].sort((a, b) => b.worth - a.worth || b.turn.row - a.turn.row)) {
          if (hits.length >= limit) break;
          const session = sessionRow(turn.session);
          const many = took.get(session.id) ?? 0;
          if (session.id === except || many >= perSession) continue;
          const hit = shown(session, turn, looked, !close);
          if (hit === undefined) continue;
          took.set(session.id, many + 1);
          hits.push(hit);
        }
        return close && hits.length > 0 ? { hits, close } : { hits };
      }, { hits: [] });
    },
    like(given, { project, except, limit = 20 }) {
      const none: Alike = { hits: [], weights: new Map() };
      if (given.length === 0) return none;
      return sound<Alike>(() => {
        const nums = projectNums(project);
        if (nums.length === 0) return none;
        const turns = turnsKept();
        const weights = given.map((word) => rarity(word, turns));
        const sums = new Map<number, { sum: number; which: number[] }>();
        given.forEach((word, at) => {
          for (const row of newest('said', `${scopeOf(nums)} AND {person agent} : ${phrase([word], false)}`, NEWEST * 8)) {
            const had = sums.get(row) ?? { sum: 0, which: [] };
            sums.set(row, { sum: had.sum + weights[at]!, which: [...had.which, at] });
          }
        });
        const hits: Alike['hits'][number][] = [];
        for (const [row, { which }] of [...sums].sort((a, b) => b[1].sum - a[1].sum || b[0] - a[0])) {
          if (hits.length >= limit) break;
          const turn = turnRow(row);
          if (turn === undefined || turn.undone === 1) continue;
          const session = sessionRow(turn.session);
          if (session.lead !== null || session.id === except) continue;
          const hit = shown(session, turn, which.map((at): Wanted => ({ pieces: [given[at]!], begins: false })), false);
          if (hit !== undefined) hits.push({ ...hit, shared: new Set(which.map((at) => given[at]!)) });
        }
        return { hits, weights: new Map(given.map((word, at) => [word, weights[at]!])) };
      }, none);
    },
    nearest(given, id) {
      const none: Alike = { hits: [], weights: new Map() };
      return sound<Alike>(() => {
        const session = sql('select * from sessions where id = ?').get(id) as SessionRow | undefined;
        if (session === undefined || given.length === 0) return none;
        const turns = turnsKept();
        const weights = given.map((word) => rarity(word, turns));
        const looked = given.map((word): Wanted => ({ pieces: [word], begins: false }));
        const asked = `{person agent} : (${given.map((word) => phrase([word], false)).join(' OR ')})`;
        const rows = sql('select rowid from said where said match ? and rowid in (select row from turns where session = ? and undone = 0) order by rowid desc limit ?').all(asked, session.num, NEWEST) as { rowid: number }[];
        let best: { turn: TurnRow; who: SaidBy; text: string; found: ReturnType<typeof matches>; which: ReadonlySet<number>; much: number } | undefined;
        // The latest first: of turns as near as each other, that one.
        for (const turn of rows.flatMap(({ rowid }) => turnRow(rowid) ?? [])) {
          readBack(session, turn, (who, text) => {
            if (who === 'tool') return true;
            const found = standing(text, looked);
            const which = new Set(found.map((one) => one.of));
            const much = (who === 'person' ? 1 : AGENTS) * weights.reduce((sum, weight, of) => (which.has(of) ? sum + weight : sum), 0);
            // Of the agent's words in one turn, the last: what came of it, not what it said on the way.
            if (much > (best?.much ?? 0) || (much === best?.much && turn === best.turn && who === 'agent' && best.who === who)) best = { turn, who, text, found, which, much };
            return false;
          });
        }
        return { hits: best === undefined ? [] : [{ ...hitOf(session, best.turn, best), shared: new Set([...best.which].map((at) => given[at]!)) }], weights: new Map(given.map((word, at) => [word, weights[at]!])) };
      }, none);
    },
    sessions({ project, except }) {
      return sound<readonly SessionLine[]>(() => {
        const nums = projectNums(project);
        if (nums.length === 0) return [];
        const rows = sql(`select s.id, t.n, t.at, t.words, t.files from sessions s join turns t on t.session = s.num where s.project in (${nums.map(String).join(', ')}) and s.lead is null and t.undone = 0 and t.words <> '' order by t.row`).all() as { id: string; n: number; at: string; words: string; files: string }[];
        const found = new Map<string, { session: string; at: string; words: { n: number; text: string }[]; files: Set<string> }>();
        for (const { id, n, at, words, files } of rows) {
          if (id === except) continue;
          let its = found.get(id);
          if (its === undefined) found.set(id, (its = { session: id, at, words: [], files: new Set() }));
          its.words.push({ n, text: words });
          for (const file of JSON.parse(files) as string[]) its.files.add(file);
        }
        return [...found.values()].map((one) => ({ ...one, files: [...one.files] }));
      }, []);
    },
    state: () => ({ reading: waiting.size > 0, ...progress, ...(problem === undefined ? {} : { problem }) }),
    async close() {
      closed = true;
      settleAll();
      letGo();
      await dismiss();
    },
  };
}

/** The words around what was found (`matches`), on one line: where the most of it stands closest together. */
export function snippetOf(text: string, found: readonly { readonly of: number; readonly from: number; readonly to: number }[]): SearchHit['snippet'] {
  let first = 0;
  let best = 0;
  for (let at = 0; at < found.length; at += 1) {
    const near = found.slice(at, at + 40).filter((one) => one.to - found[at]!.from <= SNIPPET);
    const many = new Set(near.map((one) => one.of)).size * 100 + near.length;
    if (many > best) [first, best] = [at, many];
  }
  const start = found[first]?.from ?? 0;
  const last = Math.max(start, ...found.slice(first, first + 40).filter((one) => one.to - start <= SNIPPET).map((one) => one.to));
  // What was found stands a little before the middle of what is shown.
  let from = Math.max(0, start - Math.floor((SNIPPET - Math.min(SNIPPET, last - start)) / 3));
  let to = Math.min(text.length, from + SNIPPET);
  from = Math.max(0, Math.min(from, to - SNIPPET));
  // Not in the middle of a word, nor between the halves of a character outside the basic plane.
  const inWord = (at: number): boolean => at > 0 && at < text.length && ((/[\w-]/.test(text[at - 1]!) && /[\w-]/.test(text[at]!)) || (text.charCodeAt(at) & 0xfc00) === 0xdc00);
  for (let k = 0; k < 24 && inWord(from) && from < start; k += 1) from += 1;
  for (let k = 0; k < 24 && inWord(to) && to > last; k += 1) to -= 1;
  let line = from > 0 ? '…' : '';
  /** Where each character of the text came to stand in the line: runs of space and breaks are one space. */
  const places: number[] = [];
  for (let at = from; at < to; at += 1) {
    if (!/\s/.test(text[at]!)) line += text[at]!;
    else if (line !== '' && line !== '…' && !line.endsWith(' ')) line += ' ';
    places.push(line.length - 1);
  }
  const whole = line.trimEnd();
  const marks: [number, number][] = [];
  for (const one of found) {
    if (one.from < from || one.to > to) continue;
    const mark: [number, number] = [places[one.from - from]!, places[one.to - 1 - from]! + 1];
    const before = marks.at(-1);
    // Two things looked for that overlap are lit as one.
    if (before !== undefined && mark[0] <= before[1]) before[1] = Math.max(before[1], mark[1]);
    else marks.push(mark);
  }
  return { text: to < text.length ? `${whole}…` : whole, marks };
}
