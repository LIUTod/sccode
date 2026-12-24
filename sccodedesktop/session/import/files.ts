/**
 * Conversations another agent keeps in files: finding them, their beginning for a list, and one from end to end. Files
 * are opened for reading and nothing else is done to them.
 */

import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { constants, zstdDecompressSync } from 'node:zlib';

import type { OtherAgent } from './catalog.ts';
import { recordOf, stepsIndex, type Beside } from './formats.ts';
import { wordsIn, type Facts, type Json } from './said.ts';

export interface FoundFile {
  /** Its path from the agent's folder, with `/`. */
  readonly key: string;
  readonly path: string;
  /** Milliseconds. */
  readonly changed: number;
  readonly size: number;
}

/** Lets other work of this thread through, now and then. */
export type Pause = () => Promise<void>;

// ---------- where they are

const ANY = /./;
const RECORDS = /\.jsonl$/;
type Way = readonly (string | RegExp)[];
/** The way to a conversation's file from the agent's folder of sessions, by layout: names, or what a name looks like. */
const WAYS: Readonly<Record<string, readonly Way[]>> = {
  // A folder a project; helpers' are in folders of their own there.
  projects: [[ANY, RECORDS]],
  items: [[ANY, RECORDS]],
  tree: [[ANY, RECORDS], [RECORDS]],
  owners: [[ANY, 'sessions', RECORDS]],
  // A folder a day.
  rollout: [[/^\d{4}$/, /^\d\d$/, /^\d\d$/, /^rollout-.*\.jsonl(\.zst)?$/]],
  'event-log': [[ANY, ANY, /^session(\.v\d+)?\.jsonl(\.zstd)?$/]],
  chats: [[ANY, 'chats', /^session-.*\.jsonl$/]],
  wire: [[ANY, ANY, 'agents', 'main', 'wire.jsonl']],
  steps: [[ANY, 'brain', ANY, '.system_generated', 'logs', /^transcript(_full)?\.jsonl$/]],
};
const layoutOf = (agent: OtherAgent): string => agent.layout ?? agent.format;

/** Of several files of one conversation, the one to read: the newest generation of a log, the transcript that is not cut short. */
const standsBefore = (a: string, b: string): boolean => {
  const generation = (name: string): number => Number(/\.v(\d+)\./.exec(name)?.[1] ?? (name.includes('_full') ? 1 : 0));
  return generation(a) > generation(b);
};
const ONE_A_FOLDER = new Set(['event-log', 'steps']);

/** Names gathered before the latest are chosen. */
const NAMES = 60_000;
/** Files of one agent looked at, the latest. */
export const LOOKED_AT = 5000;

const inside = (folder: string): { readonly name: string; readonly folder: boolean }[] => {
  try {
    return readdirSync(folder, { withFileTypes: true }).map((entry) => ({ name: entry.name, folder: entry.isDirectory() }));
  } catch {
    return [];
  }
};

/** Whether the agent has a folder of sessions with anything in it. */
export const hasFiles = (agent: OtherAgent, home: string): boolean => (agent.places === undefined ? [join(home, ...agent.sessions)] : agent.places.map((place) => join(home, place, 'brain'))).some((folder) => inside(folder).length > 0);

/** The agent's conversations, the latest first; `older`: how many more there are than are looked at. */
export async function filesOf(agent: OtherAgent, home: string, pause: Pause): Promise<{ readonly files: readonly FoundFile[]; readonly older: number }> {
  const root = join(home, ...agent.sessions);
  const paths: string[] = [];
  const walk = async (folder: string, way: Way): Promise<void> => {
    const [next, ...rest] = way;
    if (next === undefined || paths.length >= NAMES) return;
    if (typeof next === 'string') {
      if (rest.length > 0) return walk(join(folder, next), rest);
      paths.push(join(folder, next));
      return;
    }
    await pause();
    // Later names first (days, times), so what is left out of very many is the oldest.
    const fitting = inside(folder).filter((entry) => entry.folder === rest.length > 0 && next.test(entry.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
    if (rest.length > 0) for (const entry of fitting) await walk(join(folder, entry.name), rest);
    else {
      const one = ONE_A_FOLDER.has(layoutOf(agent)) ? fitting.reduce<(typeof fitting)[number] | undefined>((best, entry) => (best === undefined || standsBefore(entry.name, best.name) ? entry : best), undefined) : undefined;
      paths.push(...(one === undefined ? fitting : [one]).map((entry) => join(folder, entry.name)));
    }
  };
  for (const way of WAYS[layoutOf(agent)] ?? []) for (const place of agent.places ?? [undefined]) await walk(place === undefined ? root : join(root, place), place === undefined ? way : way.slice(1));

  const files: FoundFile[] = [];
  for (const [at, path] of paths.entries()) {
    if (at % 256 === 0) await pause();
    try {
      const { mtimeMs, size } = statSync(path);
      files.push({ key: relative(home, path).split(sep).join('/'), path, changed: mtimeMs, size });
    } catch {
      // Gone meanwhile, or a session without a file of its own.
    }
  }
  files.sort((a, b) => b.changed - a.changed);
  return { files: files.slice(0, LOOKED_AT), older: Math.max(0, files.length - LOOKED_AT) };
}

// ---------- what is in them

const COMPRESSED = /\.zstd?$/;
/** Read at a time. */
const PIECE = 1 << 20;
/** A line longer than this is left out and counted: pictures put into the conversation, almost always. */
const LONGEST = 32 << 20;
/** A compressed file is taken apart in memory: not one larger than this, nor one that comes to more than so much. */
const COMPRESSED_MOST = 256 << 20;
const OPENED_MOST = 1 << 30;

/** What compressed bytes hold: one frame after another, as they were appended. The end of a frame that is cut short is what there is of it. */
function opened(bytes: Buffer): Buffer {
  const parts: Buffer[] = [];
  for (let at = 0; at < bytes.length; ) {
    const { buffer, engine } = zstdDecompressSync(bytes.subarray(at), { info: true, maxOutputLength: OPENED_MOST, finishFlush: constants.ZSTD_e_continue }) as unknown as { readonly buffer: Buffer; readonly engine: { readonly bytesWritten: number } };
    parts.push(buffer);
    if (engine.bytesWritten === 0) break;
    at += engine.bytesWritten;
  }
  return Buffer.concat(parts);
}

function* piecesOf(path: string): Iterable<Buffer> {
  if (COMPRESSED.test(path)) {
    if (statSync(path).size > COMPRESSED_MOST) throw new Error('too large');
    yield opened(readFileSync(path));
    return;
  }
  const file = openSync(path, 'r');
  try {
    for (;;) {
      const buffer = Buffer.allocUnsafe(PIECE);
      const read = readSync(file, buffer, 0, PIECE, null);
      if (read === 0) return;
      yield buffer.subarray(0, read);
    }
  } finally {
    closeSync(file);
  }
}

/** Every record of a file in turn, with its line, a piece of the file at a time; gives how many lines were too long to read. */
export async function eachRecord(path: string, take: (record: Json, line: number) => boolean | void, pause: Pause): Promise<number> {
  let held: Buffer[] = [];
  let length = 0;
  let line = 0;
  let long = 0;
  let done = false;
  const end = (last: Buffer): void => {
    line += 1;
    if (length + last.length > LONGEST) long += 1;
    else {
      const record = recordOf((held.length === 0 ? last : Buffer.concat([...held, last])).toString('utf8'));
      if (record !== undefined && take(record, line) === false) done = true;
    }
    held = [];
    length = 0;
  };
  for (const piece of piecesOf(path)) {
    let from = 0;
    for (let to = piece.indexOf(10); to >= 0 && !done; to = piece.indexOf(10, from)) {
      end(piece.subarray(from, to));
      from = to + 1;
    }
    if (done) return long;
    const rest = piece.subarray(from);
    length += rest.length;
    if (length <= LONGEST) held.push(rest);
    else held = [];
    await pause();
  }
  if (length > 0) end(Buffer.alloc(0));
  return long;
}

/** Of a file in a list: its beginning, read further until `take` has what it needs, but not past the last. */
const BEGINNINGS = [32 << 10, 256 << 10, 2 << 20];
/** And its end, where the names given to it later are. */
const END = 16 << 10;

/**
 * The records at a file's beginning, and those at its end; `take` answers whether it knows enough of the beginning.
 * False when the file holds no record at all.
 */
export function beginning(path: string, take: (record: Json, line: number, part: 'beginning' | 'end') => void, enough: () => boolean): boolean {
  const file = openSync(path, 'r');
  try {
    const { size } = fstatSync(file);
    const read = (from: number, most: number): Buffer => {
      const buffer = Buffer.allocUnsafe(Math.min(most, size - from));
      return buffer.subarray(0, readSync(file, buffer, 0, buffer.length, from));
    };
    const compressed = COMPRESSED.test(path);
    let records = 0;
    let line = 0;
    /** Bytes of the text already given, always to the end of a line. */
    let given = 0;
    for (const most of BEGINNINGS) {
      // Compressed, it is opened from its start again: what was given is passed over.
      const text = compressed ? opened(read(0, most)).subarray(given) : read(given, most);
      const whole = compressed ? size <= most : given + text.length >= size;
      const until = whole ? text.length : text.lastIndexOf(10) + 1;
      for (let from = 0; from < until; ) {
        const to = text.indexOf(10, from);
        const record = recordOf(text.subarray(from, to < 0 ? until : to).toString('utf8'));
        line += 1;
        from = to < 0 ? until : to + 1;
        if (record === undefined) continue;
        records += 1;
        take(record, line, 'beginning');
      }
      given += until;
      if (whole) return records > 0;
      if (enough()) break;
    }
    if (!compressed && size > given) {
      const from = Math.max(given, size - END);
      const text = read(from, END).toString('utf8');
      // From the middle of the file it begins in the middle of a line.
      for (const one of (from > given ? text.slice(text.indexOf('\n') + 1) : text).split('\n')) {
        const record = recordOf(one);
        if (record !== undefined) take(record, 0, 'end');
      }
    }
    return records > 0;
  } finally {
    closeSync(file);
  }
}

// ---------- what stands beside them

const small = (path: string, most = 16 << 20): string | undefined => {
  try {
    return statSync(path).size > most ? undefined : readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};
const recordsIn = (path: string): readonly Json[] => (small(path) ?? '').split('\n').map(recordOf).filter((record) => record !== undefined);

/** What an agent keeps beside its conversations, read once for a list: for each file, what its reader is told. */
export function besideOf(agent: OtherAgent, home: string): (file: FoundFile) => Beside {
  const own = { answers: agent.answers, summary: agent.summary };
  if (agent.format === 'projects') return ({ key }) => ({ ...own, id: key.slice(key.lastIndexOf('/') + 1).replace(RECORDS, '') });
  if (agent.format === 'rollout' && agent.names !== undefined) {
    // A line for each name given: the latest counts.
    const names = new Map<string, string>();
    for (const record of recordsIn(join(home, ...agent.names))) if (typeof record['id'] === 'string' && wordsIn(record['thread_name']) !== undefined) names.set(record['id'], wordsIn(record['thread_name'])!);
    return () => ({ ...own, names });
  }
  if (agent.format === 'chats') return ({ path }) => ({ ...own, project: wordsIn(small(join(path, '..', '..', '.project_root'), 1 << 16)) });
  if (agent.format === 'wire')
    return ({ path }) => {
      const session = join(path, '..', '..', '..');
      const state = recordOf(small(join(session, 'state.json')) ?? '');
      return { ...own, id: session.slice(session.lastIndexOf(sep) + 1), project: wordsIn(state?.['cwd']), title: wordsIn(state?.['title']) };
    };
  if (agent.format === 'steps') {
    const places = new Map<string, ReadonlyMap<string, Facts>>();
    return ({ key }) => {
      const [place = '', , id = ''] = key.split('/');
      const at = join(home, place);
      if (!places.has(place)) places.set(place, stepsIndex(recordsIn(join(at, 'history.jsonl')), recordOf(small(join(at, 'cache', 'conversation_metadata.json')) ?? ''), recordOf(small(join(at, 'cache', 'projects.json')) ?? '')));
      return { ...own, ...places.get(place)!.get(id), id };
    };
  }
  return () => own;
}
