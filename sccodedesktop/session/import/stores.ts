/**
 * Conversations another agent keeps in a database (SQLite). It is never opened where it is: the agent may be writing
 * it, and even a reader takes locks there and can leave files beside it. It is copied with its write-ahead log into a
 * folder of ours, instantly where the file system shares blocks, and the copy is read; it goes with the thread that
 * reads (`thread.ts`). Columns differ between versions of an agent: only those a table has are asked for.
 */

import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { OtherAgent } from './catalog.ts';
import { recordOf, textOf } from './formats.ts';
import { isJson, outputOf, together, toolLine, wordsIn, type Conversation, type Json, type Piece } from './said.ts';

/** Above this a database is read only when the person chooses its agent: a copy may take a while and as much room. */
export const LARGE = 200 * 1024 * 1024;
/** Above this it is not copied. */
const TOO_LARGE = 4 * 1024 * 1024 * 1024;
/** Conversations listed of a database, the latest. */
const LISTED = 5000;
/** One of the oldest files of messages larger than this is a tool's whole output. */
const PART_FILE = 8 * 1024 * 1024;

export interface StoredSession {
  /** The database, from the agent's folder, and the session in it. */
  readonly key: string;
  readonly id: string;
  /** Milliseconds. */
  readonly updated: number;
  readonly title: string | undefined;
  readonly project: string | undefined;
  /** What the person asked first; undefined when they said nothing. */
  readonly first: string | undefined;
}

type Row = Readonly<Record<string, unknown>>;
const numberIn = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

// ---------- copies

export interface Copies {
  /** Our copy of a database as it is now, open; undefined when it cannot be copied or is none. */
  of(source: string): DatabaseSync | undefined;
  close(): void;
}

/** What tells a database's state: its file and its log, by size and time. */
function stateOf(source: string): string | undefined {
  const one = (path: string): string => {
    const { size, mtimeMs } = statSync(path);
    return `${String(size)}:${String(mtimeMs)}`;
  };
  try {
    return `${one(source)} ${existsSync(`${source}-wal`) ? one(`${source}-wal`) : '-'}`;
  } catch {
    return undefined;
  }
}

export function openCopies(folder: string): Copies {
  const open = new Map<string, { readonly state: string; readonly db: DatabaseSync; readonly file: string }>();
  let made = 0;
  const drop = (source: string): void => {
    const had = open.get(source);
    open.delete(source);
    had?.db.close();
    if (had !== undefined) for (const end of ['', '-wal', '-shm']) rmSync(had.file + end, { force: true });
  };
  return {
    of(source) {
      const had = open.get(source);
      if (had !== undefined && had.state === stateOf(source)) return had.db;
      drop(source);
      mkdirSync(folder, { recursive: true });
      const file = join(folder, `${String((made += 1))}.db`);
      // The file and its log must be of one moment: copied again when either changed meanwhile.
      for (let tries = 0; tries < 3; tries += 1) {
        const state = stateOf(source);
        try {
          if (state === undefined || statSync(source).size > TOO_LARGE) return undefined;
          copyFileSync(source, file, constants.COPYFILE_FICLONE);
          rmSync(`${file}-wal`, { force: true });
          // Its index (`-shm`) is not taken: it is made again from the log.
          if (existsSync(`${source}-wal`)) copyFileSync(`${source}-wal`, `${file}-wal`, constants.COPYFILE_FICLONE);
          if (stateOf(source) !== state) continue;
          const db = new DatabaseSync(file, { readOnly: true });
          try {
            db.prepare('SELECT count(*) FROM sqlite_master').get();
          } catch (error) {
            db.close();
            throw error;
          }
          open.set(source, { state, db, file });
          return db;
        } catch {
          for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
          return undefined;
        }
      }
      return undefined;
    },
    close() {
      for (const source of [...open.keys()]) drop(source);
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

const columnsOf = (db: DatabaseSync, table: string): ReadonlySet<string> => new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((row) => String(row['name'])));
const hasAll = (columns: ReadonlySet<string>, ...names: string[]): boolean => names.every((name) => columns.has(name));
/** A column if the table has it, or nothing under its name. */
const column = (columns: ReadonlySet<string>, name: string): string => (columns.has(name) ? name : `NULL AS ${name}`);

// ---------- what both formats of database share

const databasesOf = (agent: OtherAgent, home: string): string[] => {
  const called = new RegExp(agent.databases ?? '^$');
  const inside = (folder: string): string[] => {
    try {
      return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile() && called.test(entry.name)).map((entry) => join(folder, entry.name)).sort();
    } catch {
      return [];
    }
  };
  if (agent.format !== 'state-db') return inside(home);
  // One a profile, the usual one in the agent's own folder.
  let profiles: string[] = [];
  try {
    profiles = readdirSync(join(home, 'profiles')).filter((name) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) && name !== 'default').sort();
  } catch {
    // It has none.
  }
  return [home, ...profiles.map((name) => join(home, 'profiles', name))].flatMap(inside);
};
const keyOf = (home: string, file: string, id: string): string => `${relative(home, file).split(sep).join('/')}#${encodeURIComponent(id)}`;

/** Whether the agent has anything kept in this way. */
export const hasStore = (agent: OtherAgent, home: string): boolean => databasesOf(agent, home).length > 0 || (agent.format === 'message-parts' && existsSync(join(home, 'storage', 'session')));
/** Whether one of its databases is large enough to be read only on being asked for. */
export const isLarge = (agent: OtherAgent, home: string): boolean =>
  databasesOf(agent, home).some((file) => {
    try {
      return statSync(file).size > LARGE;
    } catch {
      return false;
    }
  });

/** Its conversations, the latest first, each once; `unread`: databases that could not be read. */
export function storedIn(agent: OtherAgent, home: string, copies: Copies): { readonly sessions: readonly StoredSession[]; readonly unread: number } {
  const found = new Map<string, StoredSession>();
  let unread = 0;
  for (const file of databasesOf(agent, home)) {
    const db = copies.of(file);
    try {
      if (db === undefined) throw new Error('not a database that can be read');
      for (const { id, ...session } of agent.format === 'state-db' ? stateSessions(db) : partsSessions(db)) {
        // The same session in two databases (one for each channel of releases): the later one.
        const key = agent.format === 'state-db' ? keyOf(home, file, id) : id;
        if ((found.get(key)?.updated ?? -1) < session.updated) found.set(key, { ...session, id, key: keyOf(home, file, id) });
      }
    } catch {
      unread += 1;
    }
  }
  // The files its first database was made from stay where they were.
  if (agent.format === 'message-parts') for (const session of partFiles(home)) if (!found.has(session.id)) found.set(session.id, session);
  return { sessions: [...found.values()].sort((a, b) => b.updated - a.updated), unread };
}

/** One of them, whole; undefined when it is not there or cannot be read. */
export function readStored(agent: OtherAgent, home: string, key: string, copies: Copies): Conversation | undefined {
  const [file, id] = key.split('#');
  if (file === undefined) return undefined;
  if (id === undefined) return agent.format === 'message-parts' ? readPartFile(home, key) : undefined;
  const source = databasesOf(agent, home).find((one) => keyOf(home, one, '') === `${file}#`);
  const db = source === undefined ? undefined : copies.of(source);
  if (db === undefined) return undefined;
  return agent.format === 'state-db' ? readState(db, decodeURIComponent(id)) : readParts(db, decodeURIComponent(id));
}

const conversation = (id: string, project: string | undefined, title: string | undefined, pieces: readonly Piece[]): Conversation | undefined => {
  const said = together(pieces);
  return said.some((one) => one.who === 'person') ? { id, project, title, said } : undefined;
};
const firstWords = (pieces: Iterable<Piece>): string | undefined => {
  for (const piece of pieces) if ('who' in piece && piece.who === 'person') return piece.text;
  return undefined;
};

// ---------- sessions, their messages and the parts of those ('message-parts')
// Three generations: files (`storage/session`, `storage/message`, `storage/part`); a database with `session`, `message`
// and `part`; and in the same file `session_v2`, `session_message` and `session_part`, into which the first ones' rows
// were copied. The older stay, so a session in both is read from the newer.

/** A part as either generation writes it, as what was said. */
function pieceOfPart(part: Json, by: 'person' | 'agent', at: number | undefined, messageId: string): Piece[] {
  if (part['type'] === 'text') {
    const text = wordsIn(part['text']);
    // Words the agent added itself: a file read in, a notice.
    return text === undefined || part['synthetic'] === true || part['ignored'] === true ? [] : [{ who: by, text, at }];
  }
  if (by === 'person') return part['type'] === 'file' && String(part['mime']).startsWith('image/') ? [{ who: 'person', text: '(a picture)', at }] : [];
  if (part['type'] !== 'tool') return [];
  const state = isJson(part['state']) ? part['state'] : {};
  const text = toolLine(part['tool'] ?? part['name'], state['input']);
  if (text === undefined) return [];
  const failed = state['status'] === 'error';
  const error = isJson(state['error']) ? state['error']['message'] : state['error'];
  const output = failed ? wordsIn(error) : (wordsIn(state['output']) ?? (Array.isArray(state['content']) ? textOf(state['content'], true) : undefined));
  // An id of its own message's: calls of two messages can have the same.
  const call = `${messageId} ${String(part['callID'] ?? part['id'] ?? text)}`;
  return [{ who: 'tool', text, at, call }, ...(output === undefined && !failed ? [] : [{ result: call, output: outputOf(output ?? ''), failed }])];
}

const RECENT = 'CASE WHEN time_updated > 0 THEN time_updated ELSE time_created END';

function partsSessions(db: DatabaseSync): Omit<StoredSession, 'key'>[] {
  const found: Omit<StoredSession, 'key'>[] = [];
  const newer = columnsOf(db, 'session_v2').has('id');
  for (const table of ['session_v2', 'session']) {
    const columns = columnsOf(db, table);
    if (!hasAll(columns, 'id', 'time_created', 'time_updated')) continue;
    // A helper's session and one put away are not in the agent's own list either.
    const which = ['1', ...(columns.has('parent_id') ? ['parent_id IS NULL'] : []), ...(columns.has('time_archived') ? ['time_archived IS NULL'] : []), ...(table === 'session' && newer ? ['id NOT IN (SELECT id FROM session_v2)'] : [])];
    for (const row of db.prepare(`SELECT id, ${column(columns, 'title')}, ${column(columns, 'directory')}, ${RECENT} AS updated FROM ${table} WHERE ${which.join(' AND ')} ORDER BY updated DESC LIMIT ${String(LISTED)}`).all()) {
      const [id, updated] = [wordsIn(row['id']), numberIn(row['updated'])];
      if (id === undefined || updated === undefined) continue;
      const first = firstWords(table === 'session' ? olderPieces(db, id, 20) : newerPieces(db, id, 20));
      if (first !== undefined) found.push({ id, updated, title: wordsIn(row['title']), project: wordsIn(row['directory']), first });
    }
  }
  return found;
}

/** `most`: only of so many of the person's messages, for what they said first. */
function* newerPieces(db: DatabaseSync, id: string, most?: number): Iterable<Piece> {
  const messages = columnsOf(db, 'session_message');
  if (!hasAll(messages, 'id', 'session_id', 'type', 'seq', 'data')) return;
  const parts = hasAll(columnsOf(db, 'session_part'), 'message_id', 'ordinal', 'data') ? db.prepare('SELECT data FROM session_part WHERE message_id = ? AND session_id = ? ORDER BY ordinal') : undefined;
  for (const row of db.prepare(`SELECT id, type, ${column(messages, 'time_created')}, data FROM session_message WHERE session_id = ? ${most === undefined ? '' : `AND type = 'user' `}ORDER BY seq${most === undefined ? '' : ` LIMIT ${String(most)}`}`).iterate(id)) {
    const data = recordOf(String(row['data']));
    if (data === undefined) continue;
    const at = numberIn(row['time_created']);
    const text = wordsIn(row['type'] === 'shell' ? data['command'] : data['text']);
    // A command the person ran themselves is theirs too.
    if (row['type'] === 'user' || row['type'] === 'shell') {
      if (text !== undefined) yield { who: 'person', text: row['type'] === 'shell' ? `!${text}` : text, at };
      continue;
    }
    if (row['type'] !== 'assistant') continue;
    // Its parts are in the message, or rows of their own when its list is empty.
    const inside = Array.isArray(data['content']) ? data['content'].filter(isJson) : [];
    const all = inside.length > 0 || parts === undefined ? inside : parts.all(String(row['id']), id).map((part) => recordOf(String(part['data']))).filter((part) => part !== undefined);
    for (const part of all) yield* pieceOfPart(part, 'agent', at, String(row['id']));
  }
}

function* olderPieces(db: DatabaseSync, id: string, most?: number): Iterable<Piece> {
  const messages = columnsOf(db, 'message');
  const partColumns = columnsOf(db, 'part');
  if (!hasAll(messages, 'id', 'session_id', 'data') || !hasAll(partColumns, 'message_id', 'data')) return;
  const order = (columns: ReadonlySet<string>): string => (columns.has('time_created') ? 'time_created, id' : 'id');
  const parts = db.prepare(`SELECT data FROM part WHERE message_id = ? ORDER BY ${order(partColumns)}`);
  let asked = 0;
  for (const row of db.prepare(`SELECT id, ${column(messages, 'time_created')}, data FROM message WHERE session_id = ? ORDER BY ${order(messages)}`).iterate(id)) {
    const role = recordOf(String(row['data']))?.['role'];
    if (role !== 'user' && (role !== 'assistant' || most !== undefined)) continue;
    if (most !== undefined && (asked += 1) > most) return;
    for (const part of parts.all(String(row['id']))) yield* pieceOfPart(recordOf(String(part['data'])) ?? {}, role === 'user' ? 'person' : 'agent', numberIn(row['time_created']), String(row['id']));
  }
}

function readParts(db: DatabaseSync, id: string): Conversation | undefined {
  for (const table of ['session_v2', 'session']) {
    const columns = columnsOf(db, table);
    const session = columns.has('id') ? db.prepare(`SELECT ${column(columns, 'title')}, ${column(columns, 'directory')} FROM ${table} WHERE id = ?`).get(id) : undefined;
    if (session !== undefined) return conversation(id, wordsIn(session['directory']), wordsIn(session['title']), [...(table === 'session' ? olderPieces(db, id) : newerPieces(db, id))]);
  }
  return undefined;
}

const recordIn = (path: string): Json | undefined => {
  try {
    return statSync(path).size > PART_FILE ? undefined : recordOf(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
};
/** The records in a folder of the oldest layout, whose names sort by time. */
function* recordsIn(folder: string): Iterable<readonly [name: string, record: Json]> {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder).filter((one) => one.endsWith('.json')).sort()) {
    const record = recordIn(join(folder, name));
    if (record !== undefined) yield [name.slice(0, -5), record];
  }
}
const timesOf = (record: Json | undefined): Json => (isJson(record?.['time']) ? record['time'] : {});

function* filePieces(home: string, id: string): Iterable<Piece> {
  for (const [message, record] of recordsIn(join(home, 'storage', 'message', id))) {
    if (record['role'] !== 'user' && record['role'] !== 'assistant') continue;
    for (const [, part] of recordsIn(join(home, 'storage', 'part', message))) yield* pieceOfPart(part, record['role'] === 'user' ? 'person' : 'agent', numberIn(timesOf(record)['created']), message);
  }
}

function* partFiles(home: string): Iterable<StoredSession> {
  const root = join(home, 'storage', 'session');
  if (!existsSync(root)) return;
  for (const project of readdirSync(root, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const [id, session] of recordsIn(join(root, project.name))) {
      const times = timesOf(session);
      if (typeof session['parentID'] === 'string' || typeof times['archived'] === 'number') continue;
      const first = firstWords(filePieces(home, id));
      if (first !== undefined) yield { key: `storage/session/${project.name}/${id}.json`, id, updated: numberIn(times['updated']) ?? numberIn(times['created']) ?? 0, title: wordsIn(session['title']), project: wordsIn(session['directory']), first };
    }
  }
}

function readPartFile(home: string, key: string): Conversation | undefined {
  if (!/^storage\/session\/[^/]+\/[^/]+\.json$/.test(key) || key.includes('..')) return undefined;
  const session = recordIn(join(home, ...dirname(key).split('/'), basename(key)));
  const id = basename(key, '.json');
  return session === undefined ? undefined : conversation(id, wordsIn(session['directory']), wordsIn(session['title']), [...filePieces(home, id)]);
}

// ---------- sessions that follow each other, and their messages ('state-db')
// When the agent sums a session up it ends it and goes on in a new one, so one conversation can be several sessions; a
// branch or a reset is one of its own. Helpers', tools', hidden and archived sessions are not in the agent's own list.
// Times are in seconds. A message summed up in place is there twice, put away and as the model goes on with it; one
// the person took back is put away only.

interface StateSession {
  readonly id: string;
  readonly parent: string | undefined;
  readonly started: number;
  readonly active: number;
  readonly ended: number | undefined;
  readonly why: string | undefined;
  readonly key: string | undefined;
  readonly tools: boolean;
  readonly helper: boolean;
  readonly unlisted: boolean;
  readonly config: Json;
  readonly title: string | undefined;
  readonly project: string | undefined;
}
const STATE_COLUMNS = ['id', 'parent_session_id', 'started_at', 'last_activity_at', 'ended_at', 'end_reason', 'source', 'created_source', 'session_key', 'model_config', 'hidden', 'archived', 'title', 'cwd'];
/** Ends after which the next session is a new conversation. */
const RESETS = new Set(['session_reset', 'session_switch', 'idle', 'daily', 'suspended', 'resume_pending_expired']);
/** A summary the agent put among the messages. */
const SUMMARY = /\[CONTEXT COMPACTION|\[CONTEXT SUMMARY\]:/;
const CHAIN = 64;

const marked = (session: StateSession, mark: string): boolean => session.config[mark] !== undefined && session.config[mark] !== null && session.config[mark] !== '';
const isReset = (child: StateSession, parent: StateSession | undefined): boolean => marked(child, '_reset_from') || (parent !== undefined && RESETS.has(parent.why ?? '') && child.key !== undefined && child.key === parent.key);
const isBranch = (child: StateSession, parent: StateSession | undefined): boolean => marked(child, '_branched_from') || (parent?.why === 'branched' && parent.ended !== undefined && child.started >= parent.ended);
const goesOn = (child: StateSession, parent: StateSession): boolean => parent.why === 'compression' && !marked(child, '_branched_from') && !marked(child, '_delegate_from') && !isReset(child, parent) && !child.tools;

function stateSessionsOf(db: DatabaseSync): ((where: string, ...values: (string | number)[]) => StateSession[]) | undefined {
  const columns = columnsOf(db, 'sessions');
  if (!hasAll(columns, 'id', 'started_at') || !hasAll(columnsOf(db, 'messages'), 'id', 'session_id', 'role', 'content', 'timestamp')) return undefined;
  const select = `SELECT ${STATE_COLUMNS.map((name) => column(columns, name)).join(', ')} FROM (SELECT *${columns.has('parent_session_id') ? '' : ', NULL AS parent_session_id'}${columns.has('last_activity_at') ? '' : ', NULL AS last_activity_at'} FROM sessions)`;
  return (where, ...values) =>
    (db.prepare(`${select} ${where}`).all(...values) as Row[]).flatMap((row) => {
      const [id, started] = [wordsIn(row['id']), numberIn(row['started_at'])];
      if (id === undefined || started === undefined) return [];
      const config = recordOf(String(row['model_config'])) ?? {};
      const one: StateSession = {
        id,
        parent: wordsIn(row['parent_session_id']),
        started,
        active: Math.max(started, numberIn(row['last_activity_at']) ?? 0),
        ended: numberIn(row['ended_at']),
        why: wordsIn(row['end_reason']),
        key: wordsIn(row['session_key']),
        tools: row['source'] === 'tool',
        helper: false,
        unlisted: Number(row['hidden'] ?? 0) !== 0 || Number(row['archived'] ?? 0) !== 0,
        config,
        title: wordsIn(row['title']),
        project: wordsIn(row['cwd']) ?? wordsIn(config['cwd']),
      };
      return [{ ...one, helper: (marked(one, '_delegate_from') || row['created_source'] === 'subagent') && !marked(one, '_reset_from') && !marked(one, '_chat_adopted') }];
    });
}

/** A conversation's sessions from its first: where each that was summed up went on (one summed up again, else one still open, else the latest). */
function chainOf(first: StateSession, ask: NonNullable<ReturnType<typeof stateSessionsOf>>): StateSession[] {
  const chain = [first];
  const rank = (session: StateSession): number => (session.why === 'compression' ? 0 : session.ended === undefined ? 1 : 2);
  for (let last: StateSession | undefined = first; last !== undefined && chain.length < CHAIN; ) {
    const parent: StateSession = last;
    const next: StateSession | undefined = parent.why !== 'compression' ? undefined : ask('WHERE parent_session_id = ?', parent.id).filter((child) => goesOn(child, parent) && !chain.some((one) => one.id === child.id)).sort((a, b) => rank(a) - rank(b) || b.active - a.active || b.started - a.started)[0];
    if (next !== undefined) chain.push(next);
    last = next;
  }
  return chain;
}

function stateSessions(db: DatabaseSync): Omit<StoredSession, 'key'>[] {
  const ask = stateSessionsOf(db);
  if (ask === undefined) throw new Error('not the tables it is known to have');
  const recent = ask(`ORDER BY COALESCE(last_activity_at, started_at) DESC LIMIT ${String(LISTED)}`);
  const known = new Map<string, StateSession | undefined>(recent.map((session) => [session.id, session]));
  const byId = (id: string | undefined): StateSession | undefined => {
    if (id === undefined) return undefined;
    if (!known.has(id)) known.set(id, ask('WHERE id = ?', id)[0]);
    return known.get(id);
  };
  /** Each conversation by its first session, with when anything last happened in it. */
  const firsts = new Map<string, number>();
  for (const session of recent) {
    let first = session;
    for (let steps = 0; steps < CHAIN; steps += 1) {
      const parent = byId(first.parent);
      if (parent === undefined || !goesOn(first, parent)) break;
      first = parent;
    }
    const parent = byId(first.parent);
    if ((first.parent === undefined || isBranch(first, parent) || isReset(first, parent)) && !first.helper && !first.tools && !first.unlisted) firsts.set(first.id, Math.max(firsts.get(first.id) ?? 0, session.active));
  }
  return [...firsts].flatMap(([id, active]) => {
    const chain = chainOf(byId(id)!, ask);
    const first = firstWords(statePieces(db, chain.slice(0, 1), 20));
    return first === undefined ? [] : [{ id, updated: active * 1000, title: chain.findLast((one) => one.title !== undefined)?.title, project: chain.find((one) => one.project !== undefined)?.project, first }];
  });
}

/** What was said in these sessions, as the agent shows it: one message a place, the copy that stands, none where it was taken back. */
function* statePieces(db: DatabaseSync, chain: readonly StateSession[], most?: number): Iterable<Piece> {
  const columns = columnsOf(db, 'messages');
  const which = ['session_id = ?', most === undefined ? "role IN ('user', 'assistant', 'tool')" : "role = 'user'", ...(columns.has('display_kind') ? ["COALESCE(display_kind, '') <> 'hidden'"] : [])];
  const places: { row?: Row; active: number; gone: boolean }[] = [];
  const at = new Map<string, (typeof places)[number]>();
  const ask = db.prepare(`SELECT id, session_id, role, timestamp, ${['active', 'compacted', 'display_order', 'message_uid', 'tool_call_id', 'display_metadata'].map((name) => column(columns, name)).join(', ')} FROM messages WHERE ${which.join(' AND ')} ORDER BY id${most === undefined ? '' : ` LIMIT ${String(most)}`}`);
  for (const { id: session } of chain)
    for (const row of ask.all(session) as Row[]) {
      if (recordOf(String(row['display_metadata']))?.['model_only'] === true) continue;
      const [order, uid] = [row['display_order'], row['message_uid']];
      const names = [...(order === null ? [] : [`place ${session} ${String(order)}`]), ...(uid === null ? [] : [`message ${String(uid)}`])];
      // An older database says neither: a copy has its time and what it answers.
      if (names.length === 0) names.push(`${String(row['role'])} ${String(row['timestamp'])} ${String(row['tool_call_id'])}`);
      let place = names.map((name) => at.get(name)).find((one) => one !== undefined);
      if (place === undefined) places.push((place = { active: -1, gone: false }));
      for (const name of names) at.set(name, place);
      const active = Number(row['active'] ?? 1);
      place.gone = active === 0 && Number(row['compacted'] ?? 0) === 0;
      if (!place.gone && active >= place.active) Object.assign(place, { row, active });
    }
  const body = db.prepare(`SELECT CAST(content AS BLOB) AS content, ${column(columns, 'tool_calls')} FROM messages WHERE id = ?`);
  for (const { row, gone } of places) {
    if (row === undefined || gone) continue;
    const said = body.get(row['id'] as number);
    const time = numberIn(row['timestamp']);
    const when = time === undefined ? undefined : time * 1000;
    const text = contentOf(said?.['content']);
    if (row['role'] === 'tool') {
      if (typeof row['tool_call_id'] === 'string') yield { result: row['tool_call_id'], output: outputOf(text), failed: false };
      continue;
    }
    // The summary stands alone, or after the person's words in one message.
    const words = text.slice(0, SUMMARY.exec(text)?.index).trim();
    if (words !== '') yield { who: row['role'] === 'user' ? 'person' : 'agent', text: words, at: when };
    if (row['role'] !== 'assistant') continue;
    for (const call of callsIn(said?.['tool_calls'])) {
      const inner = isJson(call['function']) ? call['function'] : call;
      const line = toolLine(inner['name'], inner['arguments']);
      if (line !== undefined) yield { who: 'tool', text: line, at: when, call: wordsIn(call['id']) };
    }
  }
}

/** A message's words: plain, or parts written as JSON after a mark that begins with a NUL (so it is read as bytes). */
function contentOf(bytes: unknown): string {
  const text = bytes instanceof Uint8Array ? Buffer.from(bytes).toString('utf8') : '';
  if (!text.startsWith('\0json:')) return text.trim();
  try {
    return textOf(JSON.parse(text.slice(6)), true);
  } catch {
    return '';
  }
}
function callsIn(text: unknown): readonly Json[] {
  try {
    const calls: unknown = typeof text === 'string' ? JSON.parse(text) : [];
    return Array.isArray(calls) ? calls.filter(isJson) : [];
  } catch {
    return [];
  }
}

function readState(db: DatabaseSync, id: string): Conversation | undefined {
  const ask = stateSessionsOf(db);
  const first = ask?.('WHERE id = ?', id)[0];
  if (ask === undefined || first === undefined || first.unlisted) return undefined;
  const chain = chainOf(first, ask);
  return conversation(id, chain.find((one) => one.project !== undefined)?.project, chain.findLast((one) => one.title !== undefined)?.title, [...statePieces(db, chain)]);
}
