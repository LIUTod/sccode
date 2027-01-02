/**
 * The channel behind the `sccode` command: code reaches the hands that live in sccode —
 * the web, outside services, whatever holds keys and connections — through it. One per session.
 *
 * The session opens it and says what is there and how to call it (`LibraryHandler`): recording a nested call under
 * its parent, the lock, the running. This file only carries requests: a local socket (a named pipe on Windows), a
 * secret token, and the call each process runs inside, all given to commands and Python in their environment, with
 * the `sccode` command first on their PATH.
 *
 * The folder holding the command and the socket is first on PATH for every command, including those the person lets
 * run without the lock: if confined code could write there, it could put a `git` of its own in front of the real one,
 * or a socket of its own in place of the session's. So the folder is where the lock lets no command write: in the
 * home (`LibraryOptions.place`), or this user's own folder (`ownFolder`), never the temporary folder.
 */

import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

import type { ToolDeclaration } from '@sccode/home/format';
import type { HandResult } from '@sccode/kernel';

import { ahead, commandFile, type Way } from './servers/way.ts';
import type { Environment } from './shell.ts';
import { listed, matching } from './usage.ts';

export interface LibraryHandler {
  /** What can be called. Outside services are known once reached: with `which`, only those it names need be. */
  list(which?: string): readonly ToolDeclaration[] | Promise<readonly ToolDeclaration[]>;
  /**
   * Runs one request from inside the call `parent`. A string is a refusal before anything ran (no such entry, the
   * parent has ended), said to the script as it is. `gone`: aborted once no one is there for the answer.
   */
  call(parent: string, name: string, args: unknown, live: (text: string) => void, gone: AbortSignal): Promise<HandResult | string>;
}

export interface Library {
  /** The address commands are given. */
  readonly address: string;
  /** The token a process inside the call `call` shows: it stands for that call only, so no process can speak for another. */
  tokenFor(call: string): string;
  /** `env` with what a process inside the call `call` needs to reach the library: the address, the call's token, the call, `sccode` on its PATH. */
  environment(env: Environment, call: string): Environment;
  /** How the servers are reached now; undefined while the session is joined to none. */
  way(): Way | undefined;
  close(): Promise<void>;
}

export interface LibraryOptions {
  /**
   * A folder no command may write, confined or let through: in the session's home, which is a wall to all of them
   * (`lock/places.ts`), such as `<home>/run`. The library makes a folder of its own inside it and removes it when it
   * closes. This user's own folder (`ownFolder`) when not given; the temporary folder only where there is none.
   */
  readonly place?: string;
  /** How a command reaches the servers the session is joined to (`servers/way.ts`), read as each begins; undefined while it is joined to none. */
  readonly way?: () => Way | undefined;
  /** The Node that runs the command; this one by default. */
  readonly node?: string;
}

const CLI = fileURLToPath(new URL('./sccode.mjs', import.meta.url));

/** A socket's path has a length limit (104 bytes on macOS, 108 on Linux): kept under it, with room. */
const SOCKET_BYTES = 100;

/** A library's own folder is `sccode-<pid>-…`: one a process left behind when it ended without closing is known by it. */
const OWN = /^sccode-(\d+)-/;

/** A path as a POSIX shell writes it, quoted. */
const shellQuoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

let asked: string | undefined;
/** The temporary folder macOS gives this user, whatever `TMPDIR` says; empty when it does not tell. */
function systemTemporary(): string {
  try {
    asked ??= execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    asked = '';
  }
  return asked;
}

/**
 * A folder that is this user's alone and that the lock never makes writable (`lock/places.ts`). On macOS, the per-user
 * folder that holds the temporary one: `/var/folders/…/T` is scratch and `…/C` a cache, the folder above them is
 * neither. On Linux, the runtime folder (`XDG_RUNTIME_DIR`), which confined commands do not see at all. None elsewhere.
 */
export function ownFolder(platform: NodeJS.Platform = process.platform, temporary: string = tmpdir(), env: Readonly<Record<string, string | undefined>> = process.env, system: () => string = systemTemporary): string | undefined {
  // `TMPDIR` may name another folder: then the system is asked which one is the user's.
  if (platform === 'darwin') {
    const theirs = /^(\/private)?\/var\/folders\/[^/]+\/[^/]+\/T\/?$/;
    const found = theirs.test(temporary) ? temporary : system();
    return theirs.test(found) ? dirname(found) : undefined;
  }
  if (platform === 'linux') {
    const runtime = env['XDG_RUNTIME_DIR'];
    return runtime === undefined || runtime === '' ? undefined : runtime;
  }
  return undefined;
}

/** Whether a process is still there; one that may not be signalled (another user's) is. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** A library's folder, taken away. One in use still (Windows does not take away a command that runs) is left, and cleared by a library of a later run. */
function clear(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // Left.
  }
}

/** A new folder of this library's own in `place`, this user's alone; what libraries of ended processes left there goes first. */
function folderIn(place: string): string {
  mkdirSync(place, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(place)) {
    const pid = OWN.exec(name)?.[1];
    if (pid !== undefined && Number(pid) !== process.pid && !running(Number(pid))) clear(join(place, name));
  }
  const folder = mkdtempSync(join(place, `sccode-${String(process.pid)}-`));
  chmodSync(folder, 0o700);
  return folder;
}

/**
 * Where the channel listens: a named pipe on Windows; elsewhere a socket in the library's folder, or, when that path
 * is too long for a socket, in a folder of its own in this user's own folder. Folders made here are added to `made`.
 */
function channelFor(folder: string, made: string[]): string {
  if (process.platform === 'win32') return `\\\\.\\pipe\\sccode-${randomBytes(8).toString('hex')}`;
  const inFolder = join(folder, 'channel');
  if (Buffer.byteLength(inFolder) <= SOCKET_BYTES) return inFolder;
  const own = ownFolder();
  if (own !== undefined) {
    const elsewhere = folderIn(own);
    made.push(elsewhere);
    const address = join(elsewhere, 'channel');
    if (Buffer.byteLength(address) <= SOCKET_BYTES) return address;
  }
  throw new Error(`the channel's path is too long for a socket (${inFolder}), and this user has no folder of their own with a shorter one`);
}

/** A folder this user alone enters, and a channel to listen on in it: for what this process has started to speak to it. `remove`: both are done with. */
export function ownChannel(place: string = ownFolder() ?? tmpdir()): { readonly folder: string; readonly address: string; remove(): void } {
  const folder = folderIn(place);
  const made = [folder];
  const remove = (): void => {
    for (const dir of made) clear(dir);
  };
  try {
    return { folder, address: channelFor(folder, made), remove };
  } catch (error) {
    remove();
    throw error;
  }
}

export async function openLibrary(handler: LibraryHandler, options: LibraryOptions = {}): Promise<Library> {
  const node = options.node ?? process.execPath;
  const token = randomBytes(24).toString('hex');
  const tokenFor = (call: string): string => createHmac('sha256', token).update(call).digest('hex');
  /** The token given is the one for the call the request says it runs inside. */
  const trusted = (given: unknown, call: string): boolean => {
    const expected = Buffer.from(tokenFor(call));
    return typeof given === 'string' && given.length === expected.length && timingSafeEqual(Buffer.from(given), expected);
  };
  /** Connections open now: ended when the library closes, whatever their client is doing. */
  const sockets = new Set<Socket>();

  /** One request per connection. */
  const serve = (socket: Socket): void => {
    sockets.add(socket);
    const gone = new AbortController();
    socket.on('close', () => (sockets.delete(socket), gone.abort()));
    let held = '';
    let taken = false;
    // One decoder for the connection: a character split across two chunks is joined, not garbled.
    const decoder = new StringDecoder('utf8');
    const send = (message: unknown): void => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
    };
    socket.on('error', () => {});
    socket.on('data', (chunk: Buffer) => {
      if (taken) return;
      held += decoder.write(chunk);
      const end = held.indexOf('\n');
      if (end === -1) {
        if (held.length > 16 * 1024 * 1024) socket.destroy();
        return;
      }
      const line = held.slice(0, end);
      held = '';
      taken = true;
      void answer(line).then(
        () => socket.end(),
        (error: unknown) => {
          send({ refused: `the session failed: ${error instanceof Error ? error.message : String(error)}` });
          socket.end();
        },
      );
    });
    const answer = async (line: string): Promise<void> => {
      let request: { token?: unknown; parent?: unknown; name?: unknown; args?: unknown; list?: unknown; which?: unknown };
      try {
        request = JSON.parse(line) as typeof request;
      } catch {
        return send({ refused: 'the request is not valid JSON' });
      }
      if (typeof request.parent !== 'string' || !trusted(request.token, request.parent)) return send({ refused: 'the token is not this session\'s' });
      if (request.list === true) {
        const which = typeof request.which === 'string' && request.which !== '' ? request.which : undefined;
        const list = await handler.list(which);
        return send({ list: which === undefined ? list : matching(list, which), text: listed(list, which) });
      }
      if (typeof request.name !== 'string') return send({ refused: 'say which entry to call' });
      const result = await handler.call(request.parent, request.name, request.args ?? {}, (text) => send({ live: text }), gone.signal);
      send(typeof result === 'string' ? { refused: result } : { result });
    };
  };

  const server: Server = createServer(serve);
  const { folder, address, remove } = ownChannel(options.place);
  const bin = join(folder, 'bin');
  try {
    // The command, for every shell: a script that runs the CLI under the Node that runs sccode.
    mkdirSync(bin, { mode: 0o700 });
    // On Windows it is Git's bash that runs this one: what looks like a path in the arguments is not to be written as a Windows one.
    const asGiven = process.platform === 'win32' ? "export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'\n" : '';
    writeFileSync(join(bin, 'sccode'), `#!/bin/sh\n${asGiven}ELECTRON_RUN_AS_NODE=1 exec ${shellQuoted(node)} ${shellQuoted(CLI)} "$@"\n`);
    chmodSync(join(bin, 'sccode'), 0o700);
    writeFileSync(join(bin, 'sccode.cmd'), commandFile([node, CLI], bin, { ELECTRON_RUN_AS_NODE: '1' }));
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(address, () => {
        server.off('error', fail);
        done();
      });
    });
  } catch (error) {
    remove();
    throw error;
  }

  return {
    address,
    tokenFor,
    environment(env, call) {
      const way = options.way?.();
      return { ...ahead(way === undefined ? env : ahead(env, way.bin), bin), SCCODE_SOCKET: address, SCCODE_TOKEN: tokenFor(call), SCCODE_CALL: call };
    },
    way: () => options.way?.(),
    close: () =>
      new Promise<void>((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => {
          remove();
          done();
        });
      }),
  };
}
