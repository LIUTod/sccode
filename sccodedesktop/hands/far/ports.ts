/**
 * Connections to a port as a server has it, `localhost:3000` there, over ssh: each goes by an ssh of its own (`-W`)
 * through the connection that is open, or signs in for itself where that cannot be shared (Windows). Nothing is put on
 * the server, and it opens no port of this computer.
 *
 * ssh does not say when it is through, only when it is not: what came of a connection that ended without a word is
 * kept, and asked for afterwards.
 */

import { spawn } from 'node:child_process';
import type { Duplex } from 'node:stream';

import { guarded } from '../guard.ts';
import { quoted, type Reach } from './run.ts';
import { FarError } from './sftp.ts';
import { farWhy } from './why.ts';

export interface Place {
  /** As it is called there. */
  readonly host: string;
  readonly port: number;
}
/** `refused`: nothing takes connections there; `forbidden`: the server's ssh lets nobody through to its ports; `gone`: the server is not reached. */
export type NotThrough = { readonly why: 'refused' | 'forbidden' } | { readonly why: 'gone'; readonly said: string };

const nameOf = ({ host, port }: Place): string => `${host.includes(':') ? `[${host}]` : host}:${String(port)}`;

/** What ssh says when a connection does not come about. Through the one that is open it does not say which of the two it was. */
export function notThrough(said: string): NotThrough['why'] | 'either' | undefined {
  if (/open failed: administratively prohibited/.test(said)) return 'forbidden';
  if (/open failed: connect failed/.test(said)) return 'refused';
  if (/Session open refused by peer|[Ss]tdio forwarding (?:request )?failed|open failed:/.test(said)) return 'either';
  return undefined;
}

/** So many sign in at a time, where each does so for itself: an ssh service drops some of those that come while ten are not in yet (`MaxStartups`). */
const AT_ONCE = 6;
/** ssh does not say that it is in. One that nothing was heard of for so long is taken to be: what it leads to is slow to speak. */
const SIGNS_IN_MS = 5_000;
/** Waits until it may begin, in the order they came; what it gives lets the next begin. */
function queue(most: number): () => Promise<() => void> {
  let free = most;
  const waiting: (() => void)[] = [];
  return async () => {
    if (free > 0) free -= 1;
    else await new Promise<void>((begins) => waiting.push(begins));
    let over = false;
    return () => {
      if (over) return;
      over = true;
      const next = waiting.shift();
      if (next === undefined) free += 1;
      else next();
    };
  };
}

interface Told {
  /** Something came from there. */
  readonly through: () => void;
  /** Nothing came of it; told before its end. */
  readonly failed: (why: NotThrough['why'] | 'either', said: string) => void;
}
/** Joins one of this computer's connections to that place there; each ends with the other. */
async function join(reach: Reach, turn: () => Promise<() => void>, place: Place, socket: Duplex, { through, failed }: Told): Promise<void> {
  let reached: Awaited<ReturnType<Reach>>;
  try {
    reached = await reach(['-W', nameOf(place)], []);
  } catch (error) {
    failed('gone', farWhy(error));
    socket.destroy();
    return;
  }
  let isIn = (): void => undefined;
  if (reached.alone === true) {
    isIn = await turn();
    setTimeout(isIn, SIGNS_IN_MS).unref();
  }
  if (socket.destroyed) {
    isIn();
    return reached.done();
  }
  const [program, ...args] = reached.argv;
  const child = spawn(program!, args, { env: { ...reached.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
  guarded(child);
  let said = '';
  let came = false;
  let over = false;
  const end = (error?: Error): void => {
    if (over) return;
    over = true;
    isIn();
    reached.done();
    if (!came && !socket.destroyed) {
      const why = error === undefined ? notThrough(said) : 'gone';
      if (why !== undefined) failed(why, said);
      // Neither a word of the place's nor one of ssh's about it: the connection itself is over.
      else if (said.trim() !== '') failed('gone', farWhy(new Error(said)));
    }
    if (came) socket.end();
    else socket.destroy();
  };
  child.stderr.on('data', (chunk: Buffer) => (said = (said + chunk.toString('utf8')).slice(-4_000)));
  child.stdout.once('data', () => {
    came = true;
    isIn();
    through();
  });
  child.once('error', end);
  child.once('close', () => end());
  // Closed from the other side: there is nobody to write to.
  child.stdin.on('error', () => undefined);
  socket.on('error', () => undefined);
  socket.once('close', () => void child.kill());
  socket.pipe(child.stdin);
  child.stdout.pipe(socket, { end: false });
}

type Ask = (command: string, folder: string) => Promise<{ readonly out: Buffer }>;
/** Whether something takes connections there, as the server itself sees it; undefined where it has nothing to try it with. */
async function takesThere(ask: Ask, { host, port }: Place): Promise<boolean | undefined> {
  const its = quoted(host);
  const { out } = await ask(
    `if command -v bash >/dev/null 2>&1; then bash -c 'exec 3<>"/dev/tcp/$1/$2"' - ${its} ${String(port)} >/dev/null 2>&1 && echo yes || echo no; ` +
      `elif command -v nc >/dev/null 2>&1; then nc -z -w 3 ${its} ${String(port)} </dev/null >/dev/null 2>&1 && echo yes || echo no; fi`,
    '/',
  );
  const word = out.toString('utf8').trim();
  return word === '' ? undefined : word === 'yes';
}

/** The ports of one server, and what came of the last connection to each that came to nothing. */
export interface Ports {
  join(place: Place, socket: Duplex): void;
  /** Whether the last connection to it came to nothing; undefined when none did of late. */
  failed(place: Place): 'refused' | 'gone' | undefined;
  /** Why it did, looked into where ssh does not say. */
  whyNot(place: Place): Promise<NotThrough | undefined>;
}

/** What came of a connection is told of so long after it. */
const LATELY_MS = 30_000;

export function portsOf(reach: Reach, ask: Ask, now: () => number = Date.now): Ports {
  const turn = queue(AT_ONCE);
  const last = new Map<string, { readonly why: NotThrough['why'] | 'either'; readonly said: string; readonly at: number }>();
  const of = (place: Place) => {
    const its = last.get(nameOf(place));
    return its === undefined || now() - its.at > LATELY_MS ? undefined : its;
  };
  return {
    join(place, socket) {
      const name = nameOf(place);
      void join(reach, turn, place, socket, { through: () => void last.delete(name), failed: (why, said) => void last.set(name, { why, said, at: now() }) });
    },
    failed(place) {
      const its = of(place);
      return its === undefined ? undefined : its.why === 'gone' ? 'gone' : 'refused';
    },
    async whyNot(place) {
      const its = of(place);
      if (its === undefined) return undefined;
      if (its.why === 'gone') return { why: 'gone', said: its.said };
      if (its.why !== 'either') return { why: its.why };
      try {
        return { why: (await takesThere(ask, place)) === true ? 'forbidden' : 'refused' };
      } catch (error) {
        // One where nothing can be asked in this way is there all the same.
        return error instanceof FarError && error.why === 'unsupported' ? { why: 'refused' } : { why: 'gone', said: farWhy(error) };
      }
    },
  };
}
