/**
 * The service: the host of sessions in a process of its own. One per home, held by a lock with its
 * process number; faces connect over a local socket; each face's requests are answered to that face, and what happens
 * (facts, the model's words, turns, questions) is told to every face. With no face connected and nothing running it
 * leaves, after a grace that lets a window reload — at once where the last face said that it goes for good — unless it
 * is to stay (the login item's service). Until then a goal ends the turn it is at and begins no other: it goes on when
 * sccode is opened again.
 */

import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { join } from 'node:path';

import { servicePlace } from '@sccode/session/place';
import { guardIn, holderGone, letGo, nameThisProcess, openHost, readSettings, takeLock, thisProcess, type HostSetup, type Network, type Notice, type Request } from '@sccode/session';

import { mainsNow, type Awake, type Keeper, type KeeperSetup } from './awake.ts';
import { codeStamp } from './stamp.ts';
import { watchStrain, type Strain } from './strain.ts';
import { readLines, writeLine } from './wire.ts';

export { servicePlace } from '@sccode/session/place';

export interface ServiceSetup {
  readonly home: string;
  /** How the host is made (a model connection for tests and trying the app); the home is the service's. */
  readonly host?: Omit<HostSetup, 'home'>;
  /** Stays with no face connected; otherwise it leaves once idle. */
  readonly stay?: boolean;
  /** How long it waits, idle with no face, before it leaves (ms). */
  readonly graceMs?: number;
  /** The longest what it runs may take to end as it leaves (ms). */
  readonly closeMs?: number;
  /** Which code it runs (`stamp.ts`); told to a face that asks. */
  readonly stamp?: string;
  /** Another socket and lock than the home's own. */
  readonly place?: { readonly socket: string; readonly lock: string };
  /** Keeps the computer awake while there is work (`awake.ts`); not kept so without it. */
  readonly awake?: (setup: Pick<KeeperSetup, 'wanted' | 'log'>) => Keeper;
  /** Starts a newer service in this one's place, to stay as this one was (`{service:'leave', next}`: its program and arguments). */
  readonly startNext?: (command: readonly string[]) => void;
  /** Follows the system's proxy, as a face says it. */
  readonly network?: Network;
  readonly log?: (line: string) => void;
}

export interface Service {
  readonly socket: string;
  /** Settles once it has left: closed, or idle with no face. Not after a fall. */
  readonly done: Promise<void>;
  close(): Promise<void>;
  /**
   * Ends because of a fault (`ending.ts`): what it runs is ended in order, but the faces are not told it leaves and its
   * lock stays, so they and the next one know that it did not mean to.
   */
  fall(): Promise<void>;
}

/** Requests that may change which model services there are. */
const NAMES_SERVICES: ReadonlySet<string> = new Set<Request['kind']>(['save-settings', 'connections', 'old-setup']);

/** What the last face sent as it went for good may still be on its way, or begin a turn: how long the service waits for that (ms). */
const GONE_MS = 500;
/** A turn cut off as the service leaves still has its last snapshot taken; whatever takes longer than this is hung (ms). */
const CLOSE_MS = 30_000;

/** Another service holds this home. */
export class AlreadyRunning extends Error {}

type Said = 'answers' | 'nobody' | 'unknown';
/** Whether something answers on the socket (or pipe) now, nobody is there, or neither can be told within a second. */
const askedAt = (socket: string): Promise<Said> =>
  new Promise((done) => {
    const probe = createConnection(socket);
    const finish = (said: Said): void => {
      clearTimeout(timer);
      probe.destroy();
      done(said);
    };
    const timer = setTimeout(() => finish('unknown'), 1000);
    probe.once('connect', () => finish('answers'));
    probe.once('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ENOENT' || error.code === 'ECONNREFUSED' ? 'nobody' : 'unknown'));
  });

/** How long after it took its lock a service may not listen yet. */
const STARTING_MS = 60_000;
/**
 * Windows: a lock with a live process number that is not its service's any more. Such a lock names no pipe of the
 * process (one that does is told by that, `home/store/holder.ts`), and nobody is at the pipe the service answers on,
 * though it has long been time for that.
 */
export const leftBehind = (holder: { readonly pid?: unknown; readonly at?: unknown; readonly pipe?: unknown }, said: Said, platform: NodeJS.Platform = process.platform, now = Date.now()): boolean =>
  platform === 'win32' && holder.pipe === undefined && said === 'nobody' && typeof holder.at === 'string' && now - Date.parse(holder.at) > STARTING_MS;

export async function startService(setup: ServiceSetup): Promise<Service> {
  const place = setup.place ?? servicePlace(setup.home);
  const log = setup.log ?? (() => undefined);
  mkdirSync(setup.home, { recursive: true });
  // The process and when it started, so a number another program gets later is not taken for it; the token tells this
  // service's lock from another's, even in the same process. A lock left by a process that is gone is taken over.
  const token = randomUUID();
  await nameThisProcess();
  const take = (isGone?: Parameters<typeof takeLock>[3]): ReturnType<typeof takeLock> =>
    takeLock(place.lock, { ...thisProcess(token), socket: place.socket, at: new Date().toISOString() }, guardIn({ derived: join(setup.home, 'derived') }), isGone);
  let taken = take();
  // Asked before it is believed.
  if ('heldBy' in taken && leftBehind(taken.heldBy, await askedAt(place.socket))) {
    const old = taken.heldBy;
    taken = take((holder) => holderGone(holder) || (holder.token === old.token && leftBehind(holder, 'nobody')));
  }
  if ('heldBy' in taken) throw new AlreadyRunning(`a service for this home is running (process ${String(taken.heldBy.pid)})`);
  if (taken.gone !== undefined) log(`the one before it (process ${String(taken.gone.pid)}) ended without leaving`);

  const faces = new Set<Socket>();
  /**
   * Those that said something of the protocol: only they are told what happens. A named pipe of Windows can be opened
   * for reading by another user of the computer, who can say nothing through it.
   */
  const known = new Set<Socket>();
  /** Sessions with a turn under way, background jobs running, or a member at work no turn waits for: the service does not leave while there are any. */
  const running = new Set<string>();
  const turns = new Set<string>();
  const withJobs = new Set<string>();
  const withMembers = new Set<string>();
  /** Members, which are their lead's to count: their own turns and commands are told only while their page is open, and the end of one may not be. */
  const members = new Set<string>();
  /** By project, how many terminals have a program running in front. They hold off a newer service, not leaving with no face: the window asks before it goes. */
  const inTerminals = new Map<string, number>();
  const atWork = (): number => [...inTerminals.values()].reduce((sum, count) => sum + count, running.size);
  let keeper: Keeper | undefined;
  let strain: Strain | undefined;
  const tell = (notice: Notice): void => {
    strain?.look();
    if (notice.notice === 'turn' || notice.notice === 'jobs' || notice.notice === 'members') {
      if (notice.notice === 'members') {
        for (const { session } of notice.members) {
          members.add(session);
          turns.delete(session);
          withJobs.delete(session);
        }
      }
      const set = notice.notice === 'turn' ? turns : notice.notice === 'jobs' ? withJobs : withMembers;
      const goesOn = notice.notice === 'members' ? notice.members.some((member) => member.working) : notice.notice === 'turn' ? notice.running : notice.running > 0;
      if (goesOn && !members.has(notice.session)) set.add(notice.session);
      else set.delete(notice.session);
      const were = running.size;
      running.clear();
      for (const session of [...turns, ...withJobs, ...withMembers]) running.add(session);
      // Members are told of several times a second: the wait before leaving begins once, when the last of the work ends.
      if (notice.notice !== 'members' || running.size !== were) idle();
    }
    if (notice.notice === 'terminals') {
      inTerminals.set(notice.project, notice.terminals.filter((one) => one.busy && one.exited === undefined).length);
      if (leaveWhenIdle) idle();
    }
    if (['turn', 'jobs', 'members', 'question', 'settled', 'background'].includes(notice.notice) || (notice.notice === 'fact' && notice.line.kind === 'set')) keeper?.look();
    for (const face of known) writeLine(face, notice);
  };
  /** Stays with no face: from the start (the login item's), or once a face says so (the setting was turned on). */
  let stay = setup.stay === true;
  const host = openHost({ onMains: () => mainsNow(), stays: () => stay, ...setup.host, home: setup.home }, tell);
  /** As the person set it; settings that cannot be read are as if none were set. */
  const chosen = (): Awake => {
    try {
      return readSettings(host.home).background?.awake ?? 'mains';
    } catch {
      return 'mains';
    }
  };
  strain = watchStrain({
    log,
    who: 'the service',
    running: () => Object.entries(host.counts()).map(([kind, count]) => `${kind} ${String(count)}`).join(', '),
    memory: () => ({ 'the service': process.memoryUsage.rss() / 1_048_576 }),
    waited: () => performance.eventLoopUtilization().idle,
  });
  keeper = setup.awake?.({ wanted: () => (host.atWork() ? chosen() : undefined), log });

  const stamp = setup.stamp ?? codeStamp();
  /** Asked to make way for a newer one: it leaves when nothing runs, connected faces or not. */
  let leaveWhenIdle = false;
  /** How the newer one is started; and that it is this one's to start, since no window is there to do it. */
  let next: readonly string[] | undefined;
  let mine = false;
  const makeWay = (): void => {
    mine = stay && faces.size === 0;
    void close();
  };
  let leaving: NodeJS.Timeout | undefined;
  /** Faces that said they go for good (`{service:'gone'}`): sccode was quit. One that only closes may be reloading, or have fallen, and is waited for. */
  const goes = new WeakSet<Socket>();
  /** The last face gone was one of them. */
  let forGood = false;
  /** Requests not answered yet: one of them may begin a turn. */
  let answering = 0;
  /**
   * No face for a while: no one can answer, so the person counts as away (`presence`) and questions are settled the
   * way the host settles them then. A face connecting brings them back. The grace keeps a reloading window's question.
   */
  let goingAway: NodeJS.Timeout | undefined;
  let away = false;
  const presence = (now: boolean): void => {
    if (away === now) return;
    away = now;
    void host.handle({ id: 0, kind: 'presence', away: now });
  };
  let closing: Promise<void> | undefined;
  let left!: () => void;
  const done = new Promise<void>((resolve) => (left = resolve));
  /** With no window left and not to stay: the goal at work ends its turn, and nothing begins by itself until one is there. */
  const rest = (): void => host.rest(!stay && faces.size === 0);
  function idle(): void {
    clearTimeout(leaving);
    clearTimeout(goingAway);
    if (faces.size === 0 && closing === undefined) goingAway = setTimeout(() => presence(true), setup.graceMs ?? 10_000);
    if (leaveWhenIdle && atWork() === 0 && closing === undefined) return makeWay();
    if (stay || faces.size > 0 || running.size > 0 || closing !== undefined) return;
    leaving = setTimeout(() => {
      log('idle with no face: leaving');
      void close();
    }, forGood && answering === 0 ? Math.min(GONE_MS, setup.graceMs ?? 10_000) : (setup.graceMs ?? 10_000));
  }

  /** Asks a face what the system's proxy is for each address in use: only a window can ask the system. */
  const askWays = (face: Socket): void => writeLine(face, { service: 'ways', of: host.addresses() });
  if (setup.network !== undefined) setup.network.onUnreached(() => [...known].forEach(askWays));

  const server = createServer((face) => {
    faces.add(face);
    forGood = false;
    clearTimeout(leaving);
    clearTimeout(goingAway);
    presence(false);
    rest();
    log(`a face connected (${String(faces.size)})`);
    readLines(face, (message) => {
      // The service's own words, outside the protocol: who it is, whether it stays, the system's proxy, that the face goes for good, and leave (now if idle, else once idle).
      const control = (message as { service?: unknown }).service;
      if (control === 'hello') {
        known.add(face);
        writeLine(face, { service: 'hello', stamp, pid: process.pid, running: atWork(), stay });
        if (setup.network !== undefined) askWays(face);
        return;
      }
      if (control === 'ways') return setup.network?.take((message as { ways?: unknown }).ways);
      if (control === 'stay') {
        stay = (message as { value?: unknown }).value === true;
        log(stay ? 'to stay with no face' : 'to leave when idle with no face');
        rest();
        return idle();
      }
      if (control === 'gone') return void goes.add(face);
      if (control === 'leave') {
        log('asked to leave');
        leaveWhenIdle = true;
        const { next: command } = message as { next?: unknown };
        next = Array.isArray(command) && command.length > 0 && command.every((one) => typeof one === 'string') ? command : undefined;
        if (atWork() === 0) makeWay();
        return;
      }
      const request = message as Partial<Request>;
      if (typeof request.id !== 'number' || typeof request.kind !== 'string') return;
      known.add(face);
      answering += 1;
      strain?.look();
      void host.handle(request as Request).then((response) => {
        answering -= 1;
        writeLine(face, response);
        // The model services may be others now.
        if (setup.network !== undefined && NAMES_SERVICES.has(request.kind!)) askWays(face);
        if (forGood && answering === 0) idle();
      });
    });
    face.on('error', () => undefined);
    face.on('close', () => {
      faces.delete(face);
      known.delete(face);
      forGood = goes.has(face);
      log(`a face left (${String(faces.size)})`);
      rest();
      idle();
    });
  });

  // A socket file in the way: left by a service that died, or the socket of one that runs and whose lock was lost
  // (deleted by hand, say). One that answers is running: this one is not.
  if (process.platform !== 'win32' && existsSync(place.socket)) {
    if ((await askedAt(place.socket)) === 'answers') {
      letGo(place.lock, token);
      await host.close();
      throw new AlreadyRunning('a service for this home is running (it answers on its socket)');
    }
    rmSync(place.socket, { force: true });
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(place.socket, () => resolve());
    });
  } catch (error) {
    letGo(place.lock, token);
    await host.close();
    // A named pipe another service listens on (Windows): that one is running.
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new AlreadyRunning('a service for this home is running (its pipe is in use)');
    throw error;
  }
  if (process.platform !== 'win32') chmodSync(place.socket, 0o600);
  // Turns the program stopped in with no one watching: carried on now that it runs again; a goal, once a window is there.
  rest();
  const carried = host.carryOn();
  if (carried.length > 0) log(`carrying on ${carried.join(', ')}`);
  idle();

  function close(fell = false): Promise<void> {
    closing ??= (async () => {
      clearTimeout(leaving);
      clearTimeout(goingAway);
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const face of faces) {
          if (fell) face.destroy();
          else {
            // That it goes, and that it means to, is the last thing said.
            writeLine(face, { service: 'leaving' });
            face.end();
            setTimeout(() => face.destroy(), 500).unref();
          }
        }
      });
      let late: NodeJS.Timeout | undefined;
      await Promise.race([
        host.close(),
        new Promise<void>((resolve) => {
          late = setTimeout(() => {
            log('something did not end in time: leaving without it');
            resolve();
          }, setup.closeMs ?? CLOSE_MS);
        }),
      ]);
      clearTimeout(late);
      keeper?.close();
      strain?.rest();
      if (process.platform !== 'win32') rmSync(place.socket, { force: true });
      if (fell) return;
      letGo(place.lock, token);
      if (mine && next !== undefined) {
        log('starting the newer one');
        setup.startNext?.(next);
      }
      left();
    })();
    return closing;
  }

  return { socket: place.socket, done, close: () => close(), fall: () => close(true) };
}
