/**
 * A session's record on disk: `sessions/<id>/records.jsonl`, appended line by line,
 * one writer at a time (`writer.lock`), mended on reopening after a crash.
 */

import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, fdatasync, fdatasyncSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import { IN_TURN, mends, readLines, Unsure, writeLine, type Fact, type Kind, type Line, type Read, type TurnBy, type TurnReason } from '../format/index.ts';
import { thisProcess } from './holder.ts';
import type { Home } from './home.ts';
import { guardIn, letGo, lost, takeLock } from './lock.ts';

/** `20261217T073012Z-7f3a`: when it began, and four random characters. Sorting by name is sorting by time. */
export function sessionId(now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return `${stamp}-${randomBytes(2).toString('hex')}`;
}

export interface SessionFolder {
  readonly id: string;
  readonly dir: string;
  readonly records: string;
  readonly files: string;
  readonly lock: string;
}

export function sessionFolder(home: Home, id: string): SessionFolder {
  const dir = join(home.sessions, id);
  return { id, dir, records: join(dir, 'records.jsonl'), files: join(dir, 'files'), lock: join(dir, 'writer.lock') };
}

/** The sessions in the home, oldest first. */
export function listSessions(home: Home): string[] {
  if (!existsSync(home.sessions)) return [];
  return readdirSync(home.sessions, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(home.sessions, entry.name, 'records.jsonl')))
    .map((entry) => entry.name)
    .sort();
}

/** A record as it was read, and how many bytes it had then. */
export interface ReadRecord extends Read {
  readonly size: number;
}

/** What a session's record says, read from disk. */
export function readRecord(folder: SessionFolder): ReadRecord {
  const bytes = existsSync(folder.records) ? readFileSync(folder.records) : Buffer.alloc(0);
  return { ...readLines(bytes.toString('utf8')), size: bytes.length };
}

/** So much of a record is read in a few milliseconds. */
const PART = 1 << 20;

/** A record as it is on disk now, read `part` bytes at a time and to the end of a line. */
export class RecordInParts {
  readonly #bytes: Buffer;
  readonly #part: number;
  readonly #lines: Line[] = [];
  readonly #unknown: number[] = [];
  readonly #broken: number[] = [];
  #torn = false;
  #from = 0;
  #count = 0;

  constructor(folder: SessionFolder, part = PART) {
    this.#bytes = existsSync(folder.records) ? readFileSync(folder.records) : Buffer.alloc(0);
    this.#part = part;
  }

  /** Whether there is more of it to read. */
  get more(): boolean {
    return this.#from < this.#bytes.length;
  }

  /** Whether a record of `size` is this one: it only ever grows. */
  whole(size: number): boolean {
    return size === this.#bytes.length;
  }

  /** The lines of the next part. */
  next(): readonly Line[] {
    const end = this.#bytes.indexOf(0x0a, this.#from + this.#part - 1) + 1 || this.#bytes.length;
    const read = readLines(this.#bytes.toString('utf8', this.#from, end));
    const lines = numbered(read.lines, this.#count);
    for (const line of lines) this.#lines.push(line);
    for (const line of read.unknown) this.#unknown.push(line + this.#count);
    for (const line of read.broken) this.#broken.push(line + this.#count);
    this.#torn = read.torn;
    this.#count += read.lines.length + read.unknown.length + read.broken.length;
    this.#from = end;
    return lines;
  }

  /** What was read so far: the whole of it once there is no more. */
  read(): ReadRecord {
    return { lines: this.#lines, torn: this.#torn, unknown: this.#unknown, broken: this.#broken, size: this.#from };
  }

  /** The lines that begin in its last `bytes`, each with its number; read for themselves. */
  end(bytes: number): readonly Line[] {
    const start = this.#bytes.length - bytes;
    const from = start <= 0 ? 0 : this.#bytes.indexOf(0x0a, start - 1) + 1 || this.#bytes.length;
    let before = 0;
    for (let at = this.#bytes.indexOf(0x0a); at >= 0 && at < from; at = this.#bytes.indexOf(0x0a, at + 1)) before += 1;
    return numbered(readLines(this.#bytes.toString('utf8', from)).lines, before);
  }
}
const numbered = (lines: readonly Line[], first: number): readonly Line[] => (first === 0 ? lines : lines.map((line) => ({ ...line, line: line.line + first })));

/** As `readRecord`, `rest` waited for after each part. */
export async function readRecordInParts(folder: SessionFolder, rest: () => Promise<void>, part = PART): Promise<ReadRecord> {
  const reading = new RecordInParts(folder, part);
  while (reading.more) {
    reading.next();
    await rest();
  }
  return reading.read();
}

/** How a session's last turn stands: its number, who began it, what it carries on, and how it ended (unset while open). */
export interface LastTurn {
  readonly n: number;
  readonly by: TurnBy;
  readonly continues?: number;
  readonly ended?: TurnReason;
  /** When the record last moved before anything a reopening wrote to mend it: about when the program stopped. */
  readonly stopped: string;
  /** How the session's goal stood, when the end of the record set one (`active`, `paused`, …). */
  readonly goal?: string;
  /** How it stood as the turn began. */
  readonly goalThen?: string;
  /** When a goal paused on the model service goes on by itself. */
  readonly goalResumeAt?: string;
  /** When the turn, cut off by the model service, goes on by itself: the person set it to (`set resume`). */
  readonly resumeAt?: string;
}

/**
 * How a session's last turn stands, read from the end of its record only (`tail` bytes, and further back as long as
 * the beginning of the turn is not among them), so that what a crash left can be looked for across sessions without
 * reading each record whole. A goal may have been set long before that turn: the line that did is looked for in the
 * bytes before these.
 */
export function lastTurn(folder: SessionFolder, tail = 1 << 20): LastTurn | undefined {
  if (!existsSync(folder.records)) return undefined;
  const { size } = statSync(folder.records);
  const fd = openSync(folder.records, 'r');
  try {
    for (let length = tail; ; length *= 4) {
      const from = Math.max(0, size - length);
      const bytes = Buffer.alloc(size - from);
      readSync(fd, bytes, 0, bytes.length, from);
      // Begun partway into a line: that line is left out.
      const begins = from > 0 ? bytes.indexOf('\n') + 1 : 0;
      const text = bytes.toString('utf8', begins);
      const found = lastTurnIn(text);
      if (found === undefined && from > 0) continue;
      const set = found === undefined || found.goalThen !== undefined ? undefined : goalSetBefore(fd, from + begins);
      return set === undefined ? found : lastTurnIn(`${set}\n${text}`);
    }
  } finally {
    closeSync(fd);
  }
}

/** The last line that sets a goal, in what is before this byte of a record. Within another line's words the quotes looked for are written otherwise. */
function goalSetBefore(fd: number, end: number): string | undefined {
  const bytes = Buffer.allocUnsafe(end);
  const read = bytes.subarray(0, readSync(fd, bytes, 0, end, 0));
  const at = read.lastIndexOf('{"kind":"set","what":"goal"');
  return at < 0 ? undefined : read.toString('utf8', at, read.indexOf('\n', at));
}

function lastTurnIn(text: string): LastTurn | undefined {
  let found: { n: number; by: TurnBy; goalThen?: string; continues?: number; ended?: TurnReason } | undefined;
  let stopped = '';
  let goal: string | undefined;
  let goalResumeAt: string | undefined;
  let resumeAt: string | undefined;
  for (const line of readLines(text).lines) {
    if (line.kind === 'set' && line.what === 'goal') {
      const value = line.to as { state?: unknown; resumeAt?: unknown } | null;
      goal = typeof value?.state === 'string' ? value.state : undefined;
      goalResumeAt = typeof value?.resumeAt === 'string' ? value.resumeAt : undefined;
    }
    // Until another turn begins, or an undo.
    if (line.kind === 'turn-start' || line.kind === 'undo') resumeAt = undefined;
    else if (line.kind === 'set' && line.what === 'resume') {
      const value = line.to as { at?: unknown } | null;
      resumeAt = typeof value?.at === 'string' ? value.at : undefined;
    }
    if (!mends(line) && line.at > stopped) stopped = line.at;
    if (line.kind === 'turn-start') found = { n: line.n, by: line.by, ...(goal === undefined ? {} : { goalThen: goal }), ...(line.continues === undefined ? {} : { continues: line.continues }) };
    else if (line.kind === 'turn-end' && found !== undefined && line.n === found.n) found.ended = line.reason;
  }
  return found === undefined ? undefined : { ...found, stopped, ...(goal === undefined ? {} : { goal }), ...(goalResumeAt === undefined ? {} : { goalResumeAt }), ...(resumeAt === undefined ? {} : { resumeAt }) };
}

/** The one program writing a session. */
export interface Writer {
  readonly folder: SessionFolder;
  /** The record as it stands, kept in step with every line written. */
  lines(): readonly Line[];
  /**
   * Appends a fact; it is on disk when this returns. Gives the line it became. Throws when it could not be written, and
   * `Unsure` when it is in the file all the same: but only for a fact something is done on next (`GOES_ON`). One that
   * says what was done already, as the end of a turn, is there, and there is nothing to keep from being done.
   */
  append(fact: Fact): Line;
  /**
   * The same without waiting for the disk: the line is in the file when this returns, so no end of this program takes
   * it away, and on the disk once `sure` says so, or shortly after by itself. Throws when it could not be written.
   */
  add(fact: Fact): Line;
  /**
   * Resolves once every line written so far is on the disk; lines written close together go there at once, and none of
   * it is waited for on this thread. Rejects (`Unsure`) when that failed for one of `mine`, from number `from` on.
   */
  sure(from?: number, mine?: (line: Line) => boolean): Promise<void>;
  /** The number the next line gets. */
  readonly next: number;
  /** Makes sure of what is there and lets go of the session. */
  close(): void;
}

/** What a turn goes on from, and a command of the person's about to run. */
const GOES_ON: ReadonlySet<Kind> = new Set<Kind>([...IN_TURN, 'turn-start', 'command']);

export class Busy extends Error {
  readonly holder: { readonly pid: number; readonly host: string };
  constructor(holder: { readonly pid: number; readonly host: string }) {
    super(`another sccode (process ${String(holder.pid)} on ${holder.host}) is writing this session`);
    this.holder = holder;
  }
}

/**
 * How a writer puts bytes on disk, and makes sure they are there, on this thread (`sync`) or beside it (`flush`, by
 * `sync` when only that is given); given only by tests, to fill the disk or to cut its power.
 */
export interface WriterIo {
  readonly write?: (fd: number, bytes: Buffer, from: number, length: number) => number;
  readonly sync?: (fd: number) => void;
  readonly flush?: (fd: number) => Promise<void>;
}

const flushed = (fd: number): Promise<void> => new Promise((done, failed) => fdatasync(fd, (error) => (error === null ? done() : failed(error))));

/** How long a line nothing waits for stays without being made sure of (ms). */
const SOON_MS = 20;

/**
 * How many records are made sure of at a time. Node does it on four threads that also look up files and names: one is
 * left for those, or they would wait for the disk with it.
 */
const FLUSHES = 3;
let flushing = 0;
const queue: (() => void)[] = [];
/** Does this once it is its turn. */
async function inTurn(act: () => Promise<void>): Promise<void> {
  if (flushing < FLUSHES) flushing += 1;
  else await new Promise<void>((go) => queue.push(go));
  try {
    await act();
  } finally {
    const next = queue.shift();
    if (next === undefined) flushing -= 1;
    else next();
  }
}

/**
 * Opens a session to write: makes its folder the first time (with `first`, its `session` line), takes the lock
 * (`Busy`: another writes it), finishes a torn last line, and mends what a crash left (`mend`).
 *
 * `had`: the record as it was read a moment ago, before the lock was held. A record only ever grows, so one of the same
 * size is the same: it is not read again. A long one takes longer to read than everything else about opening a session.
 */
export function openWriter(home: Home, id: string, first?: Fact, io: WriterIo = {}, had?: ReadRecord): Writer {
  const put = io.write ?? ((fd: number, bytes: Buffer, from: number, length: number): number => writeSync(fd, bytes, from, length));
  const sync = io.sync ?? fdatasyncSync;
  const flush = io.flush ?? (io.sync === undefined ? flushed : async (fd: number): Promise<void> => sync(fd));
  const folder = sessionFolder(home, id);
  mkdirSync(folder.files, { recursive: true });
  const me = thisProcess();
  const { token } = me;
  const taken = takeLock(folder.lock, { ...me, at: new Date().toISOString() }, guardIn(home));
  if ('heldBy' in taken) throw new Busy({ pid: taken.heldBy.pid, host: typeof taken.heldBy.host === 'string' ? taken.heldBy.host : hostname() });
  let fd: number | undefined;
  try {
    fd = openSync(folder.records, 'a+');
    return writerOf(folder, token, fd, { put, sync, flush }, first, had);
  } catch (error) {
    // Not opened: let go of, or this program would hold the session against itself until it ends.
    if (fd !== undefined) closeSync(fd);
    letGo(folder.lock, token);
    throw error;
  }
}

/** What the disk is asked through: `WriterIo`, whole. */
interface Io {
  readonly put: NonNullable<WriterIo['write']>;
  readonly sync: NonNullable<WriterIo['sync']>;
  readonly flush: NonNullable<WriterIo['flush']>;
}

/** The writer of a record that is open and locked, with what a crash left in it mended. */
function writerOf(folder: SessionFolder, token: string, fd: number, { put, sync, flush }: Io, first: Fact | undefined, had: ReadRecord | undefined): Writer {
  // A last line cut short by a crash would swallow the next one: end it, so it stays one broken line.
  const size = fstatSync(fd).size;
  if (size > 0) {
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    if (last[0] !== 0x0a) writeSync(fd, '\n');
  }
  const read = had !== undefined && had.size === fstatSync(fd).size ? had : readRecord(folder);
  const lines: Line[] = [...read.lines];
  let next = read.lines.length + read.unknown.length + read.broken.length + (read.torn ? 1 : 0);
  let open = true;
  /** Part of the last line went in before a write failed: the next begins on a new line, so that one stays one broken line. */
  let cut = false;

  /** The first line that is in the file and not made sure of, and since when. */
  let loose: { readonly from: number; readonly since: number } | undefined;
  /** Those that making sure of failed for. */
  const doubtful: { readonly from: number; readonly to: number; readonly why: string }[] = [];
  /** Making sure of lines now, and the one that comes after it: that takes all that is loose by then. Neither rejects. */
  let going: Promise<void> | undefined;
  let coming: Promise<void> | undefined;
  /** Its own handle: on Windows a write waits as long as its handle is being flushed. */
  let beside: number | undefined;
  let soon: NodeJS.Timeout | undefined;
  const reason = (error: unknown): string => `the record could not be written (${error instanceof Error ? error.message : String(error)})`;

  /** Makes sure of what is loose, once what is being made sure of now is done. What is written in the same moment goes with it. */
  const settle = async (): Promise<void> => {
    await going;
    await new Promise(setImmediate);
    going = inTurn(async () => {
      coming = undefined;
      if (loose === undefined || !open) return;
      const [{ from }, to] = [loose, next - 1];
      loose = undefined;
      try {
        const its = besideNow();
        if (its === undefined) sync(fd);
        else await flush(its);
      } catch (error) {
        doubtful.push({ from, to, why: reason(error) });
      }
    }).finally(() => {
      going = undefined;
      if (!open) letGoBeside();
    });
    await going;
  };
  /** Undefined where it cannot be opened (too many files open, the record moved away): the first handle serves then. */
  const besideNow = (): number | undefined => {
    try {
      return (beside ??= openSync(folder.records, 'r+'));
    } catch {
      return undefined;
    }
  };
  const letGoBeside = (): void => {
    if (beside !== undefined) closeSync(beside);
    beside = undefined;
  };
  /** What nothing waits for is made sure of all the same, a moment after it was written. */
  const look = (): void => {
    soon = undefined;
    if (loose === undefined || coming !== undefined) return;
    const left = loose.since + SOON_MS - performance.now();
    if (left > 0) later(left);
    else void (coming = settle());
  };
  const later = (ms: number): void => {
    soon = setTimeout(look, Math.ceil(ms));
    soon.unref();
  };

  /** Puts a line in the file; `now`: and on the disk, on this thread. */
  const enter = (fact: Fact, now: boolean): Line => {
    if (!open) throw new Error('this session is closed');
    const without = lost(folder.lock, token);
    if (without === 'taken') throw new Error('this session was taken over by another sccode: nothing more is written here');
    if (without !== undefined) throw new Error(`the record could not be written (${without.why})`);
    const bytes = Buffer.from(`${cut ? '\n' : ''}${writeLine(fact)}`);
    let done = 0;
    try {
      // A write may take only part of what it is given: on until it is all in.
      while (done < bytes.length) done += put(fd, bytes, done, bytes.length - done);
    } catch (error) {
      const own = done - (cut ? 1 : 0);
      if (own > 0) {
        // Part of it is in: read as a broken line, which has a number of its own; the next line begins anew.
        cut = true;
        next += 1;
      } else if (done > 0) {
        // Only the newline that ends the earlier broken line went in.
        cut = false;
      }
      throw new Error(reason(error));
    }
    cut = false;
    const line = { ...fact, line: next } as Line;
    next += 1;
    lines.push(line);
    if (!now) {
      loose ??= { from: line.line, since: performance.now() };
      if (soon === undefined) later(SOON_MS);
      return line;
    }
    try {
      sync(fd);
      // The whole file is.
      loose = undefined;
    } catch (error) {
      // All of it went in, and only making sure it is on disk failed: it is in the file, so it is a line.
      const why = reason(error);
      doubtful.push({ from: loose?.from ?? line.line, to: line.line, why });
      loose = undefined;
      if (GOES_ON.has(fact.kind)) throw new Unsure(why, line);
    }
    return line;
  };

  const writer: Writer = {
    folder,
    lines: () => lines,
    append: (fact) => enter(fact, true),
    add: (fact) => enter(fact, false),
    get next() {
      return next;
    },
    async sure(from = 0, mine = () => true) {
      const to = next - 1;
      // Lines written after it began are not in the one under way.
      await (loose === undefined ? (coming ?? going) : (coming ??= settle()));
      for (const { from: first, to: last, why } of doubtful) {
        const bad = lines.findLast((line) => line.line >= Math.max(from, first) && line.line <= Math.min(to, last) && mine(line));
        if (bad !== undefined) throw new Unsure(why, bad);
      }
    },
    close() {
      if (!open) return;
      open = false;
      clearTimeout(soon);
      try {
        // What is under way beside this is made sure of here as well: the next writer may begin at once.
        if (loose !== undefined || going !== undefined) sync(fd);
      } catch (error) {
        // They are in the file; who waits for them is told.
        doubtful.push({ from: loose?.from ?? next, to: next - 1, why: reason(error) });
      }
      loose = undefined;
      closeSync(fd);
      if (going === undefined) letGoBeside();
      letGo(folder.lock, token);
    },
  };
  if (size === 0 && first !== undefined) writer.append(first);
  for (const fact of mend(lines)) writer.append(fact);
  return writer;
}

/**
 * What a crash left unfinished: a turn begun and never ended. Each call without a result gets
 * one (`lost`), saying what is known: the lock had let it through, so it may have done part of its work; or it never
 * got that far. The turn gets an end (`lost`, by the app). So does each command of the person's without one.
 *
 * `alive`: the same for a session that went on running while its record could not be written: why it could not be, and
 * what of it is still at work, which has its end to come.
 */
export function mend(lines: readonly Line[], now = new Date(), alive?: { readonly why: string; readonly atWork: (id: string) => boolean }): Fact[] {
  let open: number | undefined;
  /** Calls without a result, by what they are called inside. */
  const pending = new Map<string, string | undefined>();
  /** Commands that went on in the background: the calls inside them are bound to no turn. */
  const jobs = new Set<string>();
  /** Whether what is called inside this one is, however far in. */
  const within = (parent: string | undefined): boolean => parent !== undefined && (jobs.has(parent) || within(pending.get(parent)));
  const loose = (): [string, string | undefined][] => [...pending].filter(([, parent]) => within(parent));
  const through = new Set<string>();
  const commands = new Set<string>();
  let last = '';
  for (const line of lines) {
    if (line.at > last) last = line.at;
    if (line.kind === 'turn-start') {
      open = line.n;
      const still = loose();
      pending.clear();
      for (const [call, parent] of still) pending.set(call, parent);
    } else if (line.kind === 'turn-end') open = undefined;
    else if (line.kind === 'call') pending.set(line.id, line.parent);
    else if (line.kind === 'gate' && line.allow) through.add(line.call);
    else if (line.kind === 'result') {
      pending.delete(line.call);
      if (line.job === true) jobs.add(line.call);
    }
    else if (line.kind === 'command') commands.add(line.id);
    else if (line.kind === 'command-end') commands.delete(line.id);
  }
  const at = now.toISOString() > last ? now.toISOString() : last;
  const what = alive === undefined ? 'sccode stopped' : 'the record could not be written';
  const over = (id: string): boolean => alive?.atWork(id) !== true;
  const ends = [...commands].filter(over).map((id): Fact => ({ kind: 'command-end', at, id, ok: false, text: `(no result: ${what} at ${last} while this ran)`, lost: true }));
  const lost = (call: string): string =>
    through.has(call) ? `No result: ${what} at ${last} while this ran; it may have done part of its work.` : `Not run: ${what} at ${last}, before this began.`;
  const results = (calls: readonly [string, string | undefined][]): Fact[] => calls.filter(([call]) => over(call)).reverse().map(([call]): Fact => ({ kind: 'result', at, call, ok: false, text: lost(call), lost: true }));
  if (open === undefined) return [...ends, ...results(loose())];
  return [
    ...ends,
    // Latest first: a nested call ends before the call it came from.
    ...results([...pending]),
    alive === undefined ? { kind: 'turn-end', at, n: open, reason: 'lost', by: 'app' } : { kind: 'turn-end', at, n: open, reason: 'failed', error: alive.why },
  ];
}
