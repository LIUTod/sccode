/**
 * A session's record on disk: `sessions/<id>/records.jsonl`, appended line by line,
 * one writer at a time (`writer.lock`), mended on reopening after a crash.
 */

import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, fdatasyncSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeSync } from 'node:fs';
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
  /** Lets go of the session. */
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

/** How a writer puts bytes on disk, and makes sure they are there; given only by tests, to fill the disk. */
export interface WriterIo {
  readonly write?: (fd: number, bytes: Buffer, from: number, length: number) => number;
  readonly sync?: (fd: number) => void;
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
  const folder = sessionFolder(home, id);
  mkdirSync(folder.files, { recursive: true });
  const me = thisProcess();
  const { token } = me;
  const taken = takeLock(folder.lock, { ...me, at: new Date().toISOString() }, guardIn(home));
  if ('heldBy' in taken) throw new Busy({ pid: taken.heldBy.pid, host: typeof taken.heldBy.host === 'string' ? taken.heldBy.host : hostname() });
  let fd: number | undefined;
  try {
    fd = openSync(folder.records, 'a+');
    return writerOf(folder, token, fd, { put, sync }, first, had);
  } catch (error) {
    // Not opened: let go of, or this program would hold the session against itself until it ends.
    if (fd !== undefined) closeSync(fd);
    letGo(folder.lock, token);
    throw error;
  }
}

/** The writer of a record that is open and locked, with what a crash left in it mended. */
function writerOf(folder: SessionFolder, token: string, fd: number, { put, sync }: { readonly put: NonNullable<WriterIo['write']>; readonly sync: NonNullable<WriterIo['sync']> }, first: Fact | undefined, had: ReadRecord | undefined): Writer {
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

  const writer: Writer = {
    folder,
    lines: () => lines,
    append(fact) {
      if (!open) throw new Error('this session is closed');
      const without = lost(folder.lock, token);
      if (without === 'taken') throw new Error('this session was taken over by another sccode: nothing more is written here');
      if (without !== undefined) throw new Error(`the record could not be written (${without.why})`);
      const bytes = Buffer.from(`${cut ? '\n' : ''}${writeLine(fact)}`);
      let done = 0;
      try {
        // A write may take only part of what it is given: on until it is all in.
        while (done < bytes.length) done += put(fd, bytes, done, bytes.length - done);
        sync(fd);
      } catch (error) {
        const why = `the record could not be written (${error instanceof Error ? error.message : String(error)})`;
        const own = done - (cut ? 1 : 0);
        if (done === bytes.length) {
          // All of it went in, and only making sure it is on disk failed: it is in the file, so it is a line.
          cut = false;
          const line = { ...fact, line: next } as Line;
          lines.push(line);
          next += 1;
          if (!GOES_ON.has(fact.kind)) return line;
          throw new Unsure(why, line);
        } else if (own > 0) {
          // Part of it is in: read as a broken line, which has a number of its own; the next line begins anew.
          cut = true;
          next += 1;
        } else if (done > 0) {
          // Only the newline that ends the earlier broken line went in.
          cut = false;
        }
        throw new Error(why);
      }
      cut = false;
      const line = { ...fact, line: next } as Line;
      next += 1;
      lines.push(line);
      return line;
    },
    close() {
      if (!open) return;
      open = false;
      closeSync(fd);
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
  const loose = (): [string, string | undefined][] => [...pending].filter(([, parent]) => parent !== undefined && jobs.has(parent));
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
