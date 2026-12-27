/**
 * The part of the index that reads the records (`search.ts`). It runs in a thread of its own, started when there is
 * something to read and let go of when it has been quiet for a while: a first reading of thousands of sessions takes
 * the index several seconds, and putting its parts in order can take a few hundred milliseconds in one go, which the
 * service must never wait for. It alone writes the index.
 *
 * Each record is read on from where it was left, turn by turn, a turn once it has ended. Nothing is kept of the text
 * but its pieces, where in the record it stands, and the beginning of what the person said in each turn.
 */

import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

import { belongsTo, type Fact } from '../format/index.ts';
import { homeAt, type Home } from './home.ts';
import { parts, pieces } from './pieces.ts';
import { sessionFolder } from './records.ts';
import { placeIn } from './within.ts';

/** Raised when what is kept changes shape: an index of another make is made again. */
export const MAKE = 2;
/**
 * `said`: what the person and the agent said in a turn, with where each piece stands, so phrases are found; `names`
 * holds the parts of names in code. `done`: what its tools were given and printed, only which pieces are in it (a
 * phrase is looked for in the record itself). `turns.words`: how the person's words began; `turns.files`: the files changed. `scope` and `__p<n>__` are the project's number.
 */
const SHAPE = `
create table sessions(num integer primary key, id text not null unique, project integer not null, title text not null, lead text, name text, read integer not null, size integer not null, current integer not null, branched integer not null, brought text);
create table projects(num integer primary key, path text not null unique);
create table turns(row integer primary key, session integer not null, n integer not null, after integer not null, at text not null, undone integer not null, places text not null, words text not null, files text not null, unique(session, n));
create virtual table said using fts5(scope, person, agent, names, content='', contentless_delete=1, tokenize="ascii tokenchars '_'");
create virtual table done using fts5(tool, content='', contentless_delete=1, detail=none, tokenize="ascii tokenchars '_'");
create virtual table counts using fts5vocab(said, 'row');
`;

const BLOCK = 1 << 20;
/** Of a long text a tool printed or was given: this much of its beginning and of its end (errors and summaries). */
const TOOL_HEAD = 800;
const TOOL_TAIL = 1600;
/** Of all a turn's tools were given and printed, and of one message, at most this much. */
const TURN_TOOLS = 32_000;
const MESSAGE = 24_000;
const BROUGHT_IN = 400_000;
const TITLE = 80;
/** Of what the person said in a turn, kept as it was: its beginning, on one line. Of a conversation brought in, its name. */
const WORDS = 120;
/** Of the files a turn changed, the first. */
const FILES = 8;
/** A text on one line, cut short. */
const oneLine = (text: string, most: number): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= most) return line;
  // Not between the halves of a character outside the basic plane.
  return `${line.slice(0, (line.charCodeAt(most - 2) & 0xfc00) === 0xd800 ? most - 2 : most - 1)}…`;
};
/** How long one transaction goes on (ms): what it read can be found once it ends. */
const TOGETHER_MS = 250;
/** Hands whose words say again what is said elsewhere (what was recalled, a note, a handoff, a list): they would be found instead of it. */
export const ECHOES: ReadonlySet<string> = new Set(['recall', 'remember', 'compact', 'todo']);

export interface SessionRow {
  readonly num: number;
  readonly id: string;
  readonly project: number;
  /** The person's first words in it, cut short; a conversation brought in has its own. */
  readonly title: string;
  readonly lead: string | null;
  readonly name: string | null;
  /** Bytes of the record read so far: up to the end of a turn, or of a line between turns. */
  readonly read: number;
  /** The record's size when it was last looked at. */
  readonly size: number;
  /** The turn the conversation stands at, and whether it ever went back to an earlier one. */
  readonly current: number;
  readonly branched: number;
  readonly brought: string | null;
}

/** A line of the record that says something: who (person, agent, tool, a conversation brought in), where, how long (bytes). */
export type Place = readonly ['p' | 'a' | 't' | 'i', number, number];

/** SQLite as this Node carries it; undefined when it was built without. Its "experimental" note is not for the person. */
export function sqlite(): typeof import('node:sqlite') | undefined {
  const emit = process.emitWarning;
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try {
    return process.getBuiltinModule('node:sqlite');
  } finally {
    process.emitWarning = emit;
  }
}

const textOf = (fact: { readonly text?: string; readonly parts?: readonly { readonly type: string; readonly text?: string }[] }): string =>
  fact.text ?? (fact.parts ?? []).flatMap((part) => (part.type === 'text' && part.text !== undefined ? [part.text] : [])).join('\n');
const ends = (text: string): string => (text.length <= TOOL_HEAD + TOOL_TAIL ? text : `${text.slice(0, TOOL_HEAD)}\n${text.slice(-TOOL_TAIL)}`);
/** What a call was given, in words: the values alone, a long one by its ends. */
function givenTo(tool: string, args: unknown): string {
  const said: string[] = [tool];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') said.push(ends(value));
    else if (Array.isArray(value)) value.slice(0, 50).forEach(walk);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(walk);
  };
  walk(args);
  return said.join('\n');
}

/** What a line of the record says, and who says it; undefined when it says nothing that is looked for. */
export function saying(fact: Fact): { readonly who: Place[0]; readonly text: string } | undefined {
  if (fact.kind === 'said') {
    if (fact.who === 'app') return undefined;
    const text = textOf(fact).slice(0, MESSAGE);
    return text === '' ? undefined : { who: fact.who === 'person' ? 'p' : 'a', text };
  }
  if (fact.kind === 'call') return ECHOES.has(fact.tool) ? undefined : { who: 't', text: givenTo(fact.tool, fact.args) };
  if (fact.kind === 'result') {
    const text = ends(textOf(fact));
    return text === '' ? undefined : { who: 't', text };
  }
  return undefined;
}

/** A conversation brought in, as it is kept in the session's `files/`. */
export function broughtIn(home: Home, id: string, file: string): string {
  if (!/^files\/[\w.-]+$/.test(file)) return '';
  try {
    return readFileSync(join(sessionFolder(home, id).dir, file), 'utf8').slice(0, BROUGHT_IN);
  } catch {
    return '';
  }
}

export interface Reader {
  /** Every record, the newest first: what each gained, and those gone. */
  all(progress: (read: number, of: number) => void): void;
  one(id: string): void;
  close(): void;
}

export function openReader(home: Home, file: string): Reader {
  const db: DatabaseSync = new (sqlite()!.DatabaseSync)(file);
  const statements = new Map<string, StatementSync>();
  const sql = (text: string): StatementSync => {
    let found = statements.get(text);
    if (found === undefined) statements.set(text, (found = db.prepare(text)));
    return found;
  };
  db.exec('pragma busy_timeout = 5000; pragma journal_mode = wal; pragma synchronous = normal; begin immediate;');
  const make = (sql('pragma user_version').get() as { user_version: number }).user_version;
  if (make === 0) db.exec(`${SHAPE} pragma user_version = ${String(MAKE)};`);
  db.exec('commit');
  if (make !== 0 && make !== MAKE) throw new Error(`the index is of another make (${String(make)})`);

  let began = 0;
  const together = (work: () => void): void => {
    if (!db.isTransaction) {
      db.exec('begin immediate');
      began = performance.now();
    }
    work();
    if (performance.now() - began > TOGETHER_MS) db.exec('commit');
  };
  const settle = (): void => void (db.isTransaction && db.exec('commit'));

  const known = (id: string): SessionRow | undefined => sql('select * from sessions where id = ?').get(id) as SessionRow | undefined;
  const projectNum = (path: string): number => {
    const has = sql('select num from projects where path = ?').get(path) as { num: number } | undefined;
    return has?.num ?? Number(sql('insert into projects(path) values (?)').run(path).lastInsertRowid);
  };
  const folderOf = (project: number): string => (sql('select path from projects where num = ?').get(project) as { path: string }).path;
  /** A lead's project, from its record, for a member read before it. */
  const projectOf = (id: string): string | undefined => {
    try {
      const fd = openSync(sessionFolder(home, id).records, 'r');
      try {
        const start = Buffer.alloc(16_384);
        const fact = JSON.parse(start.subarray(0, readSync(fd, start, 0, start.length, 0)).toString('utf8').split('\n')[0]!) as Fact;
        return fact.kind === 'session' ? belongsTo(fact) : undefined;
      } finally {
        closeSync(fd);
      }
    } catch {
      return undefined;
    }
  };
  const forget = (num: number): void => {
    for (const { row } of sql('select row from turns where session = ?').all(num) as { row: number }[]) {
      sql('delete from said where rowid = ?').run(row);
      sql('delete from done where rowid = ?').run(row);
    }
    sql('delete from turns where session = ?').run(num);
    sql('delete from sessions where num = ?').run(num);
  };

  interface Turn {
    readonly n: number;
    readonly after: number;
    readonly at: string;
    readonly person: string[];
    readonly agent: string[];
    readonly tool: string[];
    /** Files changed, from the project's folder. */
    readonly files: Set<string>;
    readonly places: Place[];
    printed: number;
  }
  const enter = (session: SessionRow, turn: Turn): void => {
    // An entry's number is when its turn began, so the newest come first by it, whichever session they are in.
    let row = Math.max(1, Date.parse(turn.at) - Date.UTC(2020, 0, 1) || 1) * 4;
    while (sql('select 1 from turns where row = ?').get(row) !== undefined) row += 1;
    const put = sql('insert or ignore into turns(row, session, n, after, at, undone, places, words, files) values (?, ?, ?, ?, ?, 0, ?, ?, ?)').run(row, session.num, turn.n, turn.after, turn.at, JSON.stringify(turn.places), oneLine(turn.n === 0 ? session.title : turn.person.join(' '), WORDS), JSON.stringify([...turn.files]));
    if (put.changes === 0) return;
    /** The pieces of some texts, a break between two of them so no phrase runs across, and the parts of names met. */
    const piecesOf = (texts: readonly string[], names: string[]): string[] =>
      texts.flatMap((text) => [
        ...pieces(text).map((piece) => {
          if (piece.last !== true) names.push(...parts(text.slice(piece.from, piece.to)).map((part) => part.text));
          return piece.text;
        }),
        '_',
      ]);
    const names: string[] = [];
    const person = piecesOf(turn.person, names).join(' ');
    const agent = piecesOf(turn.agent, names).join(' ');
    sql('insert into said(rowid, scope, person, agent, names) values (?, ?, ?, ?, ?)').run(row, `p${String(session.project)}`, person, agent, names.join(' '));
    if (turn.tool.length === 0) return;
    const inside: string[] = [];
    const tool = new Set([`__p${String(session.project)}__`, ...piecesOf(turn.tool, inside), ...inside]);
    sql('insert into done(rowid, tool) values (?, ?)').run(row, [...tool].join(' '));
  };

  /** What one record gained since it was last read. */
  const readOne = (id: string): void => {
    const folder = sessionFolder(home, id);
    let session = known(id);
    let size: number;
    try {
      size = statSync(folder.records).size;
    } catch {
      if (session !== undefined) forget(session.num);
      return;
    }
    if (session !== undefined && session.size === size) return;
    // A record is only ever added to: a shorter one is another record.
    if (session !== undefined && size < session.read) {
      forget(session.num);
      session = undefined;
    }
    let turn: Turn | undefined;
    /** Calls whose results are echoes. */
    let echoes = new Set<string>();
    const take = (fact: Fact, from: number, length: number): void => {
      if (session === undefined) {
        if (fact.kind !== 'session') return;
        const lead = fact.parent?.session;
        const project = lead === undefined ? projectNum(belongsTo(fact)) : (known(lead)?.project ?? projectNum(projectOf(lead) ?? belongsTo(fact)));
        const brought = fact.from !== null && 'imported' in fact.from ? fact.from : undefined;
        sql('insert into sessions(id, project, title, lead, name, read, size, current, branched, brought) values (?, ?, ?, ?, ?, 0, 0, 0, 0, ?)').run(id, project, brought?.title ?? '', lead ?? null, fact.parent?.name ?? null, brought?.file ?? null);
        session = known(id)!;
        const text = brought?.file === undefined ? '' : broughtIn(home, id, brought.file);
        if (text !== '') enter(session, { n: 0, after: 0, at: fact.at, person: [], agent: [text], tool: [], files: new Set(), places: [['i', 0, 0]], printed: 0 });
        return;
      }
      if (fact.kind === 'turn-start') {
        turn = { n: fact.n, after: fact.after, at: fact.at, person: [], agent: [], tool: [], files: new Set(), places: [], printed: 0 };
        echoes = new Set();
      } else if (fact.kind === 'turn-end' && turn !== undefined) {
        enter(session, turn);
        sql('update sessions set current = ? where num = ?').run(turn.n, session.num);
        turn = undefined;
      } else if (fact.kind === 'undo') sql('update sessions set current = ?, branched = 1 where num = ?').run(fact.to, session.num);
      else if (turn !== undefined) {
        if (fact.kind === 'call' && ECHOES.has(fact.tool)) echoes.add(fact.id);
        if (fact.kind === 'result') {
          for (const { path } of fact.changed ?? []) {
            const inside = placeIn(join(home.root, 'copies'), folderOf(session.project), path);
            if (turn.files.size < FILES && inside !== undefined) turn.files.add(inside);
          }
        }
        const what = fact.kind === 'result' && echoes.has(fact.call) ? undefined : saying(fact);
        if (what === undefined || (what.who === 't' && turn.printed >= TURN_TOOLS)) return;
        if (what.who === 't') turn.printed += what.text.length;
        (what.who === 'p' ? turn.person : what.who === 'a' ? turn.agent : turn.tool).push(what.text);
        turn.places.push([what.who, from, length]);
        if (what.who === 'p' && session.title === '') {
          session = { ...session, title: oneLine(what.text, TITLE) };
          sql('update sessions set title = ? where num = ?').run(session.title, session.num);
        }
      }
    };

    let fd: number;
    try {
      fd = openSync(folder.records, 'r');
    } catch {
      // It cannot be read now: tried again with the next reading. The others are read.
      return;
    }
    try {
      let at = session?.read ?? 0;
      /** Read up to here: a turn not ended yet is read again from its start, once it has. */
      let read = at;
      let rest = Buffer.alloc(0);
      const block = Buffer.alloc(BLOCK);
      for (let got = BLOCK; got === BLOCK; ) {
        try {
          got = readSync(fd, block, 0, BLOCK, at + rest.length);
        } catch {
          // So far, and no further now: what comes after is tried again with the next reading.
          size = read;
          break;
        }
        rest = Buffer.concat([rest, block.subarray(0, got)]);
        let from = 0;
        for (let end = rest.indexOf(10, from); end >= 0; end = rest.indexOf(10, from)) {
          // What the model was shown is long, on every record, and never looked for here.
          if (!rest.subarray(from, from + SHOWN.length).equals(SHOWN)) {
            let fact: Fact | undefined;
            try {
              fact = JSON.parse(rest.toString('utf8', from, end)) as Fact;
            } catch {
              // A broken line: it says nothing.
            }
            if (typeof fact === 'object' && fact !== null) take(fact, at + from, end - from);
          }
          from = end + 1;
          if (turn === undefined) read = at + from;
        }
        rest = Buffer.from(rest.subarray(from));
        at += from;
      }
      if (session === undefined) return;
      sql('update sessions set read = ?, size = ? where num = ?').run(read, size, session.num);
      const stands = known(id)!;
      if (stands.branched === 1) {
        const after = new Map((sql('select n, after from turns where session = ?').all(session.num) as { n: number; after: number }[]).map((one) => [one.n, one.after]));
        const on = new Set<number>([0]);
        for (let n: number | undefined = stands.current; n !== undefined && !on.has(n); n = after.get(n)) on.add(n);
        for (const n of after.keys()) sql('update turns set undone = ? where session = ? and n = ?').run(on.has(n) ? 0 : 1, session.num, n);
      }
    } finally {
      closeSync(fd);
    }
  };

  return {
    all(progress) {
      let ids: string[] = [];
      try {
        ids = readdirSync(home.sessions, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse();
      } catch {
        // No sessions yet.
      }
      const there = new Set(ids);
      const had = sql('select num, id, size from sessions').all() as unknown as { num: number; id: string; size: number }[];
      const sizes = new Map(had.map((one) => [one.id, one.size]));
      const behind = ids.filter((id) => {
        try {
          return statSync(sessionFolder(home, id).records).size !== sizes.get(id);
        } catch {
          return sizes.has(id);
        }
      });
      for (const one of had) if (!there.has(one.id)) together(() => forget(one.num));
      progress(0, behind.length);
      let told = performance.now();
      behind.forEach((id, at) => {
        // The newest first: what was said lately is what is looked for before a first long reading is done.
        together(() => readOne(id));
        if (performance.now() - told > TOGETHER_MS) {
          progress(at + 1, behind.length);
          told = performance.now();
        }
      });
      settle();
      progress(behind.length, behind.length);
    },
    one(id) {
      together(() => readOne(id));
      settle();
    },
    close: () => db.close(),
  };
}

const SHOWN = Buffer.from('{"kind":"shown",');

/** What `search.ts` starts this thread with, asks of it, and is told. */
export interface ReaderData {
  readonly sccodeSearch: { readonly root: string; readonly file: string };
}
export type ReaderAsk = { readonly ask: number; readonly session?: string };
export type ReaderTell = { readonly read: number; readonly of: number } | { readonly done: number } | { readonly failed: string; readonly broken: boolean };

/** Whether an error says the index's file is no good (cut short, not one at all), rather than in use or out of room. */
export const isBroken = (error: unknown): boolean => [11, 26].includes(((error as { errcode?: number }).errcode ?? 0) & 0xff);
/** For the one that made it: also of another make, or without a table it made itself. */
const isNoGood = (error: unknown): boolean => isBroken(error) || /another make|no such (table|column)/.test(String(error));

const given = (workerData as Partial<ReaderData> | null)?.sccodeSearch;
if (given !== undefined && parentPort !== null) {
  const port = parentPort;
  const tell = (what: ReaderTell): void => port.postMessage(what);
  let reader: Reader | undefined;
  port.on('message', ({ ask, session }: ReaderAsk) => {
    try {
      reader ??= openReader(homeAt(given.root), given.file);
      if (session === undefined) reader.all((read, of) => tell({ read, of }));
      else reader.one(session);
      tell({ done: ask });
    } catch (error) {
      try {
        reader?.close();
      } catch {
        // Broken past closing.
      }
      reader = undefined;
      tell({ failed: error instanceof Error ? error.message : String(error), broken: isNoGood(error) });
    }
  });
}
