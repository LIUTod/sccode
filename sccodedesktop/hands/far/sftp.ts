/**
 * Files on a server, over the channel ssh has for them (SFTP, version 3): the ssh service of Linux, macOS and Windows
 * brings it along, so nothing is put there for it. What went wrong comes back as what it was, not as words to be read,
 * and a file is put in the place of another in one step where the service can do that.
 *
 * It speaks over two streams: who starts ssh, and as whom, is decided elsewhere (`machine.ts`).
 */

import type { Readable, Writable } from 'node:stream';

/** `gone`: the connection ended; `unsupported`: this service does not do that. */
export type FarWhy = 'missing' | 'rights' | 'gone' | 'unsupported' | 'other';
export class FarError extends Error {
  readonly why: FarWhy;
  /** The temporary file of a `replace` that may still be there, where it could not be taken away: its whole path. */
  readonly left?: string;
  constructor(why: FarWhy, message: string, left?: string) {
    super(message);
    this.why = why;
    if (left !== undefined) this.left = left;
  }
}

export interface FarStat {
  readonly kind: 'file' | 'folder' | 'link' | 'pipe' | 'socket' | 'device';
  readonly size: number;
  /** Permission bits. */
  readonly mode: number;
  readonly changed: Date;
  readonly uid: number;
  readonly gid: number;
}

export interface Sftp {
  /** The path as it really is there, links followed; of one that is not there, that of the part that is, with the rest. */
  real(path: string): Promise<string>;
  /** Undefined: there is nothing. `itself`: a link as a link, not what it leads to. */
  look(path: string, itself?: boolean): Promise<FarStat | undefined>;
  entries(path: string): Promise<readonly { readonly name: string; readonly stat: FarStat }[]>;
  /** A regular file, whole; its size when that is more than `limit`. */
  read(path: string, limit: number): Promise<{ readonly bytes: Buffer; readonly stat: FarStat } | { readonly tooBig: number } | { readonly not: FarStat['kind'] }>;
  /** Puts `contents` there as a whole: whose the file is and its permissions stay. The folders it lies in are made. Where it fails, its error says what is `left`. */
  replace(path: string, contents: Buffer, temporary: string): Promise<void>;
  makeFolder(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Ended, by itself or by `close`. */
  readonly over: boolean;
  close(): void;
}

const [INIT, VERSION, OPEN, CLOSE, READ, WRITE, LSTAT, FSTAT, SETSTAT, FSETSTAT, OPENDIR, READDIR, REMOVE, MKDIR] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const [REALPATH, STAT, RENAME] = [16, 17, 18];
const [STATUS, HANDLE, DATA, NAME, ATTRS, EXTENDED] = [101, 102, 103, 104, 105, 200];
const [EOF, MISSING, RIGHTS, UNSUPPORTED] = [1, 2, 3, 8];
const [FOR_READING, FOR_WRITING, CREATES, ONLY_NEW] = [0x01, 0x02, 0x08, 0x20];
const [HAS_SIZE, HAS_OWNER, HAS_MODE, HAS_TIMES, HAS_MORE] = [0x1, 0x2, 0x4, 0x8, 0x80000000];

/** So much is read or written with one question: more than every service has to take is refused by some. */
const PIECE = 32_768;
/** So many of them under way at once: a server far away answers late, not slowly. */
const AT_ONCE = 24;
/** No answer to anything for so long: the channel is given up. */
const SILENT_MS = 30_000;
/** The most one answer may be; and what may stand before the first, from start-up files that print something. */
const [LONGEST, GREETING] = [1_048_576, 65_536];

class Packet {
  readonly #parts: Buffer[] = [];
  byte(value: number): this {
    this.#parts.push(Buffer.from([value]));
    return this;
  }
  number(value: number): this {
    const its = Buffer.alloc(4);
    its.writeUInt32BE(value >>> 0);
    this.#parts.push(its);
    return this;
  }
  long(value: number): this {
    const its = Buffer.alloc(8);
    its.writeBigUInt64BE(BigInt(value));
    this.#parts.push(its);
    return this;
  }
  text(value: string | Buffer): this {
    const its = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
    this.number(its.length);
    this.#parts.push(its);
    return this;
  }
  get bytes(): Buffer {
    return Buffer.concat(this.#parts);
  }
}
/** Reads one from its beginning; throws where it is shorter than it says. */
class Reading {
  #at = 0;
  readonly bytes: Buffer;
  constructor(bytes: Buffer) {
    this.bytes = bytes;
  }
  number(): number {
    this.#at += 4;
    return this.bytes.readUInt32BE(this.#at - 4);
  }
  long(): number {
    this.#at += 8;
    return Number(this.bytes.readBigUInt64BE(this.#at - 8));
  }
  raw(): Buffer {
    const length = this.number();
    if (this.#at + length > this.bytes.length) throw new RangeError('shorter than it says');
    this.#at += length;
    return this.bytes.subarray(this.#at - length, this.#at);
  }
  text(): string {
    return this.raw().toString('utf8');
  }
  get done(): boolean {
    return this.#at >= this.bytes.length;
  }
  stat(): FarStat {
    const has = this.number();
    const size = (has & HAS_SIZE) === 0 ? 0 : this.long();
    const [uid, gid] = (has & HAS_OWNER) === 0 ? [0, 0] : [this.number(), this.number()];
    const mode = (has & HAS_MODE) === 0 ? 0o100644 : this.number();
    const [, changed] = (has & HAS_TIMES) === 0 ? [0, 0] : [this.number(), this.number()];
    if ((has & HAS_MORE) !== 0) for (let left = this.number(); left > 0; left -= 1) void (this.raw(), this.raw());
    const kind = ({ 0o040000: 'folder', 0o120000: 'link', 0o010000: 'pipe', 0o140000: 'socket', 0o020000: 'device', 0o060000: 'device' } as const)[mode & 0o170000] ?? 'file';
    return { kind, size, mode: mode & 0o7777, changed: new Date(changed * 1000), uid, gid };
  }
}

const parentOf = (path: string): string => path.replace(/\/+[^/]*$/, '') || '/';

/** Speaks with the service at the other end of the two streams. `ended`: resolves with why, once there is no other end any more. */
export async function openSftp(channel: { readonly input: Writable; readonly output: Readable; readonly ended: Promise<string>; readonly end: () => void }, silentMs = SILENT_MS): Promise<Sftp> {
  interface Waiting {
    readonly done: (answer: { readonly type: number; readonly its: Reading }) => void;
    readonly fail: (error: FarError) => void;
  }
  const waiting = new Map<number, Waiting>();
  const extensions = new Set<string>();
  let gone: FarError | undefined;
  let next = 0;
  let silent: ReturnType<typeof setTimeout> | undefined;
  let greeted!: () => void;
  let refused!: (error: FarError) => void;
  const greeting = new Promise<void>((done, fail) => ([greeted, refused] = [done, fail]));

  const leave = (why: string): void => {
    if (gone !== undefined) return;
    gone = new FarError('gone', why);
    clearTimeout(silent);
    refused(gone);
    for (const { fail } of waiting.values()) fail(gone);
    waiting.clear();
    channel.end();
  };
  /** Every answer is a sign that it is there; with nothing asked, none is waited for. */
  const watch = (): void => {
    clearTimeout(silent);
    if (gone !== undefined || (waiting.size === 0 && had !== undefined)) return;
    silent = setTimeout(() => leave(`no answer for ${String(Math.round(silentMs / 1000))} s`), silentMs);
    silent.unref();
  };
  /** Undefined until the first answer is there. */
  let had: true | undefined;

  let rest: Buffer = Buffer.alloc(0);
  const take = (type: number, body: Buffer): void => {
    if (type === VERSION && had === undefined) {
      had = true;
      const its = new Reading(body);
      its.number();
      while (!its.done) {
        extensions.add(its.text());
        its.raw();
      }
      return greeted();
    }
    const its = new Reading(body);
    const id = its.number();
    const one = waiting.get(id);
    waiting.delete(id);
    one?.done({ type, its });
  };
  channel.output.on('data', (chunk: Buffer) => {
    if (gone !== undefined) return;
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    if (had === undefined) {
      // The first answer is known by its look: what a start-up file printed before it is passed over.
      let at = 0;
      while (at + 9 <= rest.length && !(rest[at + 4] === VERSION && rest.readUInt32BE(at) >= 5 && rest.readUInt32BE(at) < 8192 && rest.readUInt32BE(at + 5) === 3)) at += 1;
      if (at + 9 > rest.length) return void (rest.length > GREETING && leave('what came is no file channel'));
      rest = rest.subarray(at);
    }
    try {
      while (rest.length >= 5) {
        const length = rest.readUInt32BE(0);
        if (length < 1 || length > LONGEST) return leave('what came is no file channel');
        if (rest.length < 4 + length) break;
        take(rest[4]!, rest.subarray(5, 4 + length));
        rest = rest.subarray(4 + length);
      }
    } catch (error) {
      return leave(error instanceof Error ? error.message : String(error));
    }
    // What is kept is a part of a large piece of memory otherwise.
    if (rest.length > 0) rest = Buffer.from(rest);
    watch();
  });
  channel.output.on('error', () => undefined);
  channel.input.on('error', () => undefined);
  void channel.ended.then(leave);

  const send = (type: number, body: Buffer): void => {
    const head = Buffer.alloc(5);
    head.writeUInt32BE(body.length + 1);
    head[4] = type;
    channel.input.write(Buffer.concat([head, body]));
  };
  const ask = (type: number, fill: (packet: Packet) => Packet): Promise<{ readonly type: number; readonly its: Reading }> =>
    new Promise((done, fail) => {
      if (gone !== undefined) return fail(gone);
      const id = (next = (next + 1) >>> 0);
      waiting.set(id, { done, fail });
      send(type, fill(new Packet().number(id)).bytes);
      if (waiting.size === 1) watch();
    });
  const failed = (code: number, words: string): FarError => {
    const why = code === MISSING ? 'missing' : code === RIGHTS ? 'rights' : code === UNSUPPORTED ? 'unsupported' : 'other';
    return new FarError(why, why === 'missing' ? 'there is no such file or folder' : why === 'rights' ? 'permission denied' : words === '' ? 'it failed' : words);
  };
  /** The answer of the kind that was asked for; undefined at the end of what there is. */
  const answer = async (wanted: number, type: number, fill: (packet: Packet) => Packet): Promise<Reading | undefined> => {
    const { type: is, its } = await ask(type, fill);
    if (is === wanted) return its;
    if (is !== STATUS) throw new FarError('other', 'an answer of another kind');
    const code = its.number();
    if (code === EOF) return undefined;
    throw failed(code, its.done ? '' : its.text());
  };
  /** Done, or it throws why not. */
  const act = async (type: number, fill: (packet: Packet) => Packet): Promise<void> => {
    const { its } = await ask(type, fill);
    const code = its.number();
    if (code !== 0) throw failed(code, its.done ? '' : its.text());
  };

  const open = async (path: string, flags: number, mode?: number): Promise<Buffer> => {
    const its = await answer(HANDLE, OPEN, (packet) => (mode === undefined ? packet.text(path).number(flags).number(0) : packet.text(path).number(flags).number(HAS_MODE).number(mode)));
    if (its === undefined) throw new FarError('other', 'it could not be opened');
    return Buffer.from(its.raw());
  };
  const close = (handle: Buffer): Promise<void> => act(CLOSE, (packet) => packet.text(handle));
  /** Does `work` at places one after another, so many of them at once; ends at the first that fails, once those under way are done. */
  const allOf = async (places: readonly number[], work: (at: number) => Promise<void>): Promise<void> => {
    let at = 0;
    let wrong: unknown;
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, places.length) }, async () => {
        while (at < places.length && wrong === undefined) {
          const place = places[(at += 1) - 1]!;
          await work(place).catch((error: unknown) => (wrong ??= error));
        }
      }),
    );
    if (wrong !== undefined) throw wrong;
  };
  const writeAll = (handle: Buffer, contents: Buffer): Promise<void> =>
    allOf(
      Array.from({ length: Math.ceil(contents.length / PIECE) }, (_, n) => n * PIECE),
      (at) => act(WRITE, (packet) => packet.text(handle).long(at).text(contents.subarray(at, at + PIECE))),
    );
  const look = async (path: string, itself = false): Promise<FarStat | undefined> => {
    try {
      return (await answer(ATTRS, itself ? LSTAT : STAT, (packet) => packet.text(path)))?.stat();
    } catch (error) {
      if (error instanceof FarError && error.why === 'missing') return undefined;
      throw error;
    }
  };
  const makeFolder = async (path: string): Promise<void> => {
    const there = await look(path);
    if (there?.kind === 'folder') return;
    if (there !== undefined) throw new FarError('other', `${path} is not a folder`);
    if (parentOf(path) !== path) await makeFolder(parentOf(path));
    await act(MKDIR, (packet) => packet.text(path).number(0)).catch(async (error: unknown) => {
      // Made by another meanwhile.
      if ((await look(path))?.kind !== 'folder') throw error;
    });
  };
  const remove = (path: string): Promise<void> => act(REMOVE, (packet) => packet.text(path));
  /** In one step where the service can; otherwise what stands there is set aside until the new one is in its place. */
  const renameOver = async (from: string, to: string, aside: string): Promise<void> => {
    if (extensions.has('posix-rename@openssh.com')) return act(EXTENDED, (packet) => packet.text('posix-rename@openssh.com').text(from).text(to));
    const had = (await look(to, true)) !== undefined;
    if (had) await act(RENAME, (packet) => packet.text(to).text(aside));
    try {
      await act(RENAME, (packet) => packet.text(from).text(to));
    } catch (error) {
      if (had) await act(RENAME, (packet) => packet.text(aside).text(to));
      throw error;
    }
    if (had) await remove(aside).catch(() => undefined);
  };

  send(INIT, new Packet().number(3).bytes);
  watch();
  await greeting;

  return {
    async real(path) {
      let at = path;
      const rest: string[] = [];
      for (;;) {
        // The service says a path of its own even for one whose last part is not there: then it is no link either.
        const its = await answer(NAME, REALPATH, (packet) => packet.text(at)).catch((error: unknown) => {
          if (error instanceof FarError && error.why === 'gone') throw error;
          return undefined;
        });
        if (its !== undefined && its.number() > 0) {
          const found = its.text().replaceAll('\\', '/');
          return rest.length === 0 ? found : `${found.replace(/\/$/, '')}/${rest.reverse().join('/')}`;
        }
        if (parentOf(at) === at) return path;
        rest.push(at.slice(at.lastIndexOf('/') + 1));
        at = parentOf(at);
      }
    },
    look,
    async entries(path) {
      const its = await answer(HANDLE, OPENDIR, (packet) => packet.text(path));
      if (its === undefined) return [];
      const handle = Buffer.from(its.raw());
      const found: { name: string; stat: FarStat }[] = [];
      try {
        for (;;) {
          const some = await answer(NAME, READDIR, (packet) => packet.text(handle));
          if (some === undefined) break;
          for (let left = some.number(); left > 0; left -= 1) {
            const name = some.text();
            some.raw();
            const stat = some.stat();
            if (name !== '.' && name !== '..') found.push({ name, stat });
          }
        }
      } finally {
        await close(handle).catch(() => undefined);
      }
      return found;
    },
    async read(path, limit) {
      const there = await look(path);
      if (there === undefined) throw new FarError('missing', 'there is no such file or folder');
      // Opening a pipe would wait for who writes to it.
      if (there.kind !== 'file') return { not: there.kind };
      const handle = await open(path, FOR_READING);
      try {
        const stat = (await answer(ATTRS, FSTAT, (packet) => packet.text(handle)))?.stat() ?? there;
        if (stat.size > limit) return { tooBig: stat.size };
        const bytes = Buffer.alloc(stat.size);
        let end = stat.size;
        await allOf(
          Array.from({ length: Math.ceil(stat.size / PIECE) }, (_, n) => n * PIECE),
          async (from) => {
            for (let at = from; at < Math.min(from + PIECE, end); ) {
              const piece = (await answer(DATA, READ, (packet) => packet.text(handle).long(at).number(Math.min(from + PIECE, stat.size) - at)))?.raw();
              // It became shorter meanwhile.
              if (piece === undefined || piece.length === 0) return void (end = Math.min(end, at));
              piece.copy(bytes, at);
              at += piece.length;
            }
          },
        );
        // Some files say they are empty and are not (those under /proc); one may have grown.
        const more: Buffer[] = [];
        for (let at = end; end === stat.size; ) {
          const piece = (await answer(DATA, READ, (packet) => packet.text(handle).long(at).number(PIECE)))?.raw();
          if (piece === undefined || piece.length === 0) break;
          more.push(Buffer.from(piece));
          at += piece.length;
          if (at > limit) return { tooBig: at };
        }
        return { bytes: Buffer.concat([bytes.subarray(0, end), ...more]), stat };
      } finally {
        await close(handle).catch(() => undefined);
      }
    },
    async replace(path, contents, temporary) {
      const folder = parentOf(path);
      const was = await look(path);
      if (was !== undefined && was.kind !== 'file') throw new FarError('other', was.kind === 'folder' ? 'it is a folder, not a file' : `it is not a regular file but a ${was.kind}`);
      if (was === undefined) await makeFolder(folder);
      const beside = `${folder === '/' ? '' : folder}/${temporary}`;
      /** Into the file itself: where nothing may be put beside it, or a new one could not be made its owner's. */
      const within = async (): Promise<void> => {
        const handle = await open(path, FOR_WRITING);
        try {
          await writeAll(handle, contents);
          await act(FSETSTAT, (packet) => packet.text(handle).number(HAS_SIZE).long(contents.length));
        } finally {
          await close(handle);
        }
      };
      let handle: Buffer;
      try {
        handle = await open(beside, FOR_WRITING | CREATES | ONLY_NEW, was?.mode ?? 0o666);
      } catch (error) {
        if (was !== undefined && error instanceof FarError && error.why === 'rights') return within();
        // It may have been made, and only the answer lost.
        throw error instanceof FarError && error.why === 'gone' ? new FarError('gone', error.message, beside) : error;
      }
      try {
        try {
          if (was !== undefined) {
            const mine = (await answer(ATTRS, FSTAT, (packet) => packet.text(handle)))?.stat();
            if (mine !== undefined && (mine.uid !== was.uid || mine.gid !== was.gid)) {
              const given = await act(FSETSTAT, (packet) => packet.text(handle).number(HAS_OWNER).number(was.uid).number(was.gid)).then(() => true, (error: unknown) => {
                if (error instanceof FarError && error.why === 'gone') throw error;
                return false;
              });
              if (!given) {
                await close(handle).catch(() => undefined);
                await remove(beside);
                return await within();
              }
            }
          }
          await writeAll(handle, contents);
          // Last: whom a file belongs to and what is in it may take some of its permissions away.
          if (was !== undefined) await act(FSETSTAT, (packet) => packet.text(handle).number(HAS_MODE).number(was.mode)).catch(() => act(SETSTAT, (packet) => packet.text(beside).number(HAS_MODE).number(was.mode)));
          if (extensions.has('fsync@openssh.com')) await act(EXTENDED, (packet) => packet.text('fsync@openssh.com').text(handle));
        } catch (error) {
          await close(handle).catch(() => undefined);
          throw error;
        }
        await close(handle);
        await renameOver(beside, path, `${beside}-was`);
      } catch (error) {
        const away = await remove(beside).then(() => true, (still: unknown) => still instanceof FarError && still.why === 'missing');
        throw away || !(error instanceof FarError) ? error : new FarError(error.why, error.message, beside);
      }
    },
    makeFolder,
    remove,
    get over() {
      return gone !== undefined;
    },
    close: () => leave('closed'),
  };
}
