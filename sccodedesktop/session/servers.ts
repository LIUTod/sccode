/**
 * The person's servers, watched. The program does it, no model: each has one connection of its own
 * (`hands/servers/dial.ts`), read often while someone looks and once a minute otherwise. What it comes to is told to
 * the window; what goes over a line the person set, fails or cannot be reached any more is noted, and told once.
 * Nothing is watched while this computer sleeps or sccode does not run: that is noted too.
 *
 * What ssh asks (a password, whether a server's key is the right one) is the person's to answer, in the window. A
 * password is held in memory while sccode runs, for the connection to come back by itself; it is written nowhere.
 */

import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { addressIn, busyBetween, dial, FarError, farMachine, FOR_OURS, holdsKeys, keyFile, knownHosts, mostOf, nameFor, onPath, openAskpass, openPort, ownChannel, shownAs, sshConfig, startsScripts, thereAs, wayTo, type Address, type Askpass, type Dial, type DialEvent, type DialWhy, type Environment, type FarMachine, type HostKey, type KnownHost, type Listening, type OpenedPort, type Place, type Program, type Prompt, type Reached, type ServerLook as Look, type ServiceNow, type Wanted, type Way, type Typed } from '@sccode/hands';
import { addServer, changeServer, isServerName, isUnlisted, LINES, readServers, removeServer, renameOver, sameServer, setUnlisted, type FarServer, type Home, type KeptServer, type ServerPatch, type ServerReading } from '@sccode/home/store';

import { checksOn, dayHere, dayOf, dropLog, NO_LOG, PART_MS, readLog, withNote, withReading, writeLog, type ServerLog, type ServerNote } from './serverlog.ts';

export type { DialWhy, HostKey, KnownHost, ServerNote, ServerReading, ServiceNow };

export interface ReadingView {
  readonly id: ServerReading;
  /** Of all there is, 0 to 1; and from where on the person is told. */
  readonly of: number;
  readonly line: number;
  /** Bytes, of the memory and the disk; `at`: which disk it is, the fullest of them. */
  readonly used?: number;
  readonly all?: number;
  readonly at?: string;
  /** The last 24 hours in equal parts, the newest last; null: nothing was read then. */
  readonly past: readonly (number | null)[];
}

/** What is wrong with one: a reading over its line, or a service or container that failed; since when. `under`: since when the reading is under its line again, not for long enough yet to be well. */
export type ServerTrouble = { readonly since: string } & ({ readonly what: ServerReading; readonly under?: string; readonly most?: { readonly name: string; readonly of: number } } | { readonly what: 'service'; readonly name: string; readonly of: 'service' | 'container' });

/** What ssh asks the person. `again`: what they gave before was not taken. */
export interface ServerAsks {
  readonly kind: Prompt['kind'];
  readonly text: string;
  readonly key?: HostKey;
  readonly again?: true;
}

/** How far a connection is: `net`, the way there; `print`, its key; `login`; `read`, how it stands. */
export type ServerStep = 'net' | 'print' | 'login' | 'read';

export interface ServerView {
  readonly name: string;
  /** As it is given to ssh: `deploy@web-1.example:2222`. */
  readonly address: string;
  /** The file of the key the person gave for it; and what it is reached through (`home/store/servers.ts`). */
  readonly key?: string;
  readonly jump?: string;
  /** The address it is known by: where it is reached, as far as that can be told. */
  readonly ip?: string;
  /** What it calls itself within its own network, where that is another. */
  readonly inner?: string;
  readonly system?: string;
  /** How it stands cannot be read, though it is there and commands run on it: its system is none of those known here, or the account may not (`said`: in that system's words). */
  readonly unread?: 'system' | 'rights';
  readonly cores?: number;
  /** Seconds since it was started. */
  readonly up?: number;
  /** Milliseconds there and back. */
  readonly delay?: number;
  /** `comes`: not read yet; `ok`; `over`: something is wrong with it (`trouble`); `away`: it cannot be reached; `off`: the person has it not watched. */
  readonly state: 'comes' | 'ok' | 'over' | 'away' | 'off';
  /** Since when it is away. */
  readonly since?: string;
  readonly why?: DialWhy;
  /** What ssh said last. */
  readonly said?: string;
  readonly step?: ServerStep;
  /** How it let sccode in: `publickey`, `password`. */
  readonly by?: string;
  readonly asks?: ServerAsks;
  readonly trouble?: ServerTrouble;
  /** The person wants to hear no more of what is wrong until it is over. */
  readonly quiet?: true;
  readonly readings: readonly ReadingView[];
  /** Bytes a second. */
  readonly net?: { readonly down: number; readonly up: number };
  readonly services: readonly ServiceNow[];
  /** So many others of the system's own are well. */
  readonly others: number;
  readonly notes: readonly ServerNote[];
  readonly patrol?: string;
  readonly looks: boolean;
  /** The folders of the projects that work with it, the one that did last first. */
  readonly projects: readonly string[];
  /** Ports of it that stand open on this computer, each with the number it has here. */
  readonly ports?: readonly { readonly port: number; readonly here: number }[];
  /** Those of its programs, as they were when they were last asked for (`listens`). */
  readonly listens?: readonly Listening[];
  /** No command of a session gets there: see `SessionServer`. */
  readonly apart?: true;
}

/** One on its way in: kept once its state was read. */
export interface ServerComing {
  readonly name: string;
  readonly address: string;
  readonly key?: string;
  readonly step: ServerStep;
  readonly by?: string;
  readonly system?: string;
  readonly asks?: ServerAsks;
  readonly why?: DialWhy;
  readonly said?: string;
}

/** What ssh asks about one that a session adds (`ServersForSessions.enter`), as its person is told. */
export interface ServerAsked {
  readonly name: string;
  readonly address: string;
  readonly asks: ServerAsks;
}
/** One a session is to have, as it was given to it: there already; or how it would be kept, by which name and with which key; or why it cannot be. */
export type ServerMeant = { readonly there: string } | { readonly name: string; readonly address: string; readonly key?: string } | { readonly not: 'address' | 'key' };

/** What the person is told of, once for each time. */
export type ServerNews = Extract<ServerNote, { readonly kind: 'over' | 'failed' | 'away' }>;

export interface ServersSetup {
  readonly home: Home;
  readonly now: () => Date;
  readonly environment: () => Promise<Environment>;
  /** The person's own folder, with their ssh settings. */
  readonly person?: string;
  /** Another program in the place of the system's ssh: for trying the app. */
  readonly ssh?: { readonly program: string; readonly first: readonly string[] };
  /** These stand otherwise now, or the one on its way in does: told a few times a second at most. */
  readonly changed: (names: readonly string[]) => void;
  readonly news: (server: string, news: ServerNews) => void;
  /** The agent is given one to look into, unwatched; gives the session. Undefined when it cannot be now. */
  readonly check?: (server: KeptServer, about: 'over' | 'patrol') => string | undefined;
  /** How often one is read while someone looks, and otherwise; how long until a connection is tried again. For tests. */
  readonly paces?: { readonly near: number; readonly far: number; readonly again: readonly number[]; readonly lasts?: Readonly<Record<ServerReading, number>> };
}

/** One of them as a session knows it. */
export interface SessionServer {
  readonly name: string;
  /** As it is given to ssh. */
  readonly address: string;
  /** What else it is called in a command: its address, and names of it in the person's ssh settings. */
  readonly hosts: readonly string[];
  /** Where it listens there, when that is not 22. */
  readonly port?: number;
  /** The file of the key the person gave for it. */
  readonly key?: string;
  /** The folders of the projects that work with it. */
  readonly projects?: readonly string[];
  readonly system?: string;
  /** It runs Windows; and what reads a command sent there (`cmd`, `powershell`), once that is known. */
  readonly windows?: true;
  readonly shell?: string;
  /** When the person added it. */
  readonly added: string;
  /** It lets sccode in by what the person typed, and this system's ssh cannot share that way: no command gets there. */
  readonly apart?: true;
}
/** Why what the person typed is not taken: `address`: it is none; `there`: one with it is there already; `key`: there is no such file of a key. */
export type NotTaken = 'address' | 'there' | 'key';
export interface ServersForSessions {
  all(): readonly SessionServer[];
  /** The files of keys the person gave for them, but for those by custom kept as keys, which other programs use too and which are asked about (`holdsKeys`). */
  keys(): readonly string[];
  /** The way there of one session: to those it is joined to, and to no others. */
  wayFor(joined: (server: Pick<SessionServer, 'name' | 'added'>) => boolean): SessionWay;
  /** The one a project lies on (`home/store/far.ts`), for its files and commands: all sessions share it. */
  machine(which: FarServer): FarMachine;
  /** What else than `localhost` a page there may call that server: its name, and its address within its own network. */
  itself(which: FarServer): readonly string[];
  /** How each stands. */
  stand(): readonly ServerView[];
  /** What `enter` would make of these words; nothing is begun. */
  meant(typed: string, key?: string): ServerMeant;
  /**
   * Adds one, as the person does in the window, and settles once it is one of theirs, or with why it is not: then
   * nothing is left of it. What ssh asks is put to `ask`, whose signal ends when that is asked no more (it was answered
   * on the page of the servers, or the connection ended); no value ends the way in.
   */
  enter(typed: string, more: { readonly key?: string; readonly signal: AbortSignal; readonly ask: (what: ServerAsked, signal: AbortSignal) => Promise<string | null | undefined> }): Promise<{ readonly name: string } | { readonly why: string; readonly said?: string }>;
}
export interface SessionWay {
  /** Undefined while there is no server. What is started with it goes by it for as long as it runs. */
  way(): Way | undefined;
  /** The session was joined to one, or left one: that holds for what it has running too. */
  changed(): void;
  close(): void;
}

export interface Servers {
  list(): readonly ServerView[];
  one(name: string): ServerView | undefined;
  coming(): ServerComing | undefined;
  /** It as a project's place keeps it (`home/store/far.ts`). */
  far(name: string): FarServer | undefined;
  /** Whether there is a connection to it now. */
  isUp(which: FarServer): boolean;
  /** Opens a port of it on this computer, one that is open already as it is; gives the number it has here. */
  openPort(name: string, port: number): Promise<number>;
  /** A web address as this computer reaches it: one that is on that server (`localhost` there) by its port, opened here; any other as it is. */
  openHere(name: string, address: string): Promise<string>;
  /** By its number here. */
  closePort(name: string, here: number): void;
  /** Someone looks: read often for a while from now on. */
  near(): void;
  /** The hosts of the person's own ssh settings that are not here yet, without those they took out of this list. */
  known(): readonly KnownHost[];
  /** One of them is taken out of that list, or put back in it: their settings stay as they are. */
  unlist(name: string, out: boolean): void;
  /** Begins to add one, as the person typed it, or by its name in their settings (`known`); `key`: the file of a key they chose for it, which holds unless one that is there was typed; why not. */
  add(typed: string, known?: true, key?: string): NotTaken | undefined;
  /** What ssh asks of this one (of the one on its way in without a name) is answered; undefined: it is not. */
  answer(server: string | undefined, value: string | undefined): void;
  /** The one on its way in is given up. */
  leave(): void;
  /** What the person set for it; why its address is not taken. */
  change(name: string, patch: ServerPatch): NotTaken | undefined;
  /** This project works with it, or does no more; one that is not there is passed over. */
  works(name: string, project: string, does?: boolean): void;
  /** No more is said of what is wrong now, until it is over. */
  hush(name: string): void;
  /** Which ports its programs take connections at is read with the next look, which comes now. */
  listens(name: string): void;
  retry(name: string): void;
  /** The person had it looked into, in this session: it stands among what happened to it. */
  checked(name: string, session: string): void;
  remove(name: string): void;
  /** Looks at what is due by the clock. */
  beat(now: Date): void;
  /** How one is reached from a command: ssh by sccode's settings. Undefined while there is none to reach. */
  reach(): { readonly program: string; readonly first: readonly string[]; readonly config: string } | undefined;
  /** What a terminal of the person's own on one runs here: ssh, which asks in it what it has to know. `command`: what runs there, instead of what a terminal there runs. Undefined: there is no such server now. */
  terminal(which: string | FarServer, command?: string): readonly string[] | undefined;
  /** For the commands of a session. */
  readonly forSessions: ServersForSessions;
  close(): void;
}

export const [NEAR_MS, FAR_MS] = [5_000, 60_000];
/** Read often for so long after someone looked. */
export const LOOKED_MS = 15_000;
const AGAIN_MS = [2_000, 5_000, 15_000, 30_000];
/** How long a reading is over its line before the person is told, and under it again before it is well; a full disk does not empty by itself. */
export const LASTS_MS: Readonly<Record<ServerReading, number>> = { cpu: 5 * 60_000, memory: 5 * 60_000, disk: 0 };
/** What was told of within the hour goes to and fro: it is told again only when it lasts. */
const [LATELY_MS, LATELY_LASTS_MS] = [3_600_000, 5 * 60_000];
export const AWAY_MS = 3 * 60_000;
/** With no reading for longer than this it was not watched. */
const UNWATCHED_MS = 10 * 60_000;
/** It looks into one by itself so often a day at most. */
export const CHECKS_A_DAY = 3;
/** What was not looked through at its time is within so long after it. */
const PATROL_LATE_MS = 12 * 3_600_000;
const SERVICES_MS = 60_000;
/** What is to be done there waits so long for one that is on its way in. */
const COMES_MS = 20_000;
/** What no new try will mend: it waits for the person. */
/** Why one is not reached, as the model is told, before what ssh said of it. */
const AWAY: Readonly<Partial<Record<DialWhy, string>>> = {
  ssh: 'this computer has no ssh',
  key: 'ssh does not use the file of its key, which others on this computer may read',
  offline: 'this computer is in no network',
  name: 'there is no such address',
  route: 'no way leads to it',
  timeout: 'it does not answer',
  refused: 'it refused the connection',
  closed: 'it closed the connection',
  changed: 'it shows another key than it did, which the person has to look into',
  declined: 'its key was not accepted by the person',
  denied: 'it did not let the person in',
  lost: 'the connection was lost',
};
const STAYS: ReadonlySet<DialWhy> = new Set(['ssh', 'key', 'changed', 'declined', 'denied']);

/** The system's ssh. On Windows its own before one that came with another program: only its own signs in by the system's keys. */
function systemSsh(env: Environment): string {
  const own = join(env['SystemRoot'] ?? 'C:/Windows', 'System32/OpenSSH/ssh.exe');
  return (process.platform === 'win32' && existsSync(own) ? own : onPath(['ssh'], env)) ?? 'ssh';
}

const READINGS: readonly ServerReading[] = ['cpu', 'memory', 'disk'];

/** Within a network of its own, and nowhere else. */
const isInner = (ip: string): boolean => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd])/i.test(ip);
/** An address a proxy on this computer gives a name in place of its own: the range is kept for trying networks out. */
const isStandIn = (ip: string): boolean => /^198\.1[89]\./.test(ip);
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Those a text names, by name or address, each as a word of its own: who said yes to the text said yes to them. */
export const namedIn = (text: string, all: readonly SessionServer[]): readonly string[] =>
  all.filter(({ name, hosts }) => [name, ...hosts].some((one) => new RegExp(`(?<![\\w.-])${escaped(one)}(?![\\w-]|\\.\\w)`).test(text))).map(({ name }) => name);

/** Those the person points at with `@` in their words: `@web-1`, not the `deploy@web-1` of an address. */
export const pointedAt = (text: string, all: readonly SessionServer[]): readonly string[] =>
  all.filter(({ name }) => new RegExp(`(?<![\\p{L}\\p{N}_.+-])@${escaped(name)}(?![\\p{L}\\p{N}_-]|[.:][\\p{L}\\p{N}])`, 'u').test(text)).map(({ name }) => name);

/** What one look into a server may spend, when sccode has it looked into by itself. */
export const CHECK_TOKENS = 200_000;
const SAID: Readonly<Record<ServerReading, string>> = { cpu: 'CPU', memory: 'Memory', disk: 'Disk' };
const share = (of: number): string => `${String(Math.round(of * 100))} %`;
/** In a session's name, which is the same in every language: `web-1 · / 96%`. */
const NAMED: Readonly<Record<ServerReading, string>> = { cpu: 'CPU', memory: 'RAM', disk: '/' };
/** The session's name and what it is given, when sccode has a server looked into that is not well. */
export function checkOf({ name, address, system, readings, services, trouble }: ServerView): { readonly title: string; readonly words: string } {
  const over = readings.filter(({ of, line }) => of >= line);
  const bad = services.filter(({ is }) => is === 'bad');
  const most = trouble !== undefined && 'most' in trouble && trouble.most !== undefined ? ` ${trouble.most.name} uses most of it.` : '';
  const found = [
    ...over.map(({ id, of, line, at }) => `${SAID[id]}${at === undefined ? '' : ` (${at})`} is at ${share(of)}, its line is ${share(line)}.${trouble?.what === id ? `${most} So since ${trouble.since}.` : ''}`),
    ...bad.map((one) => `The ${one.kind} ${one.name} has failed.`),
  ];
  return {
    title: `${name} · ${[...over.map(({ id, of, at }) => `${at ?? NAMED[id]} ${String(Math.round(of * 100))}%`), ...bad.map((one) => one.name)].slice(0, 2).join(' · ')}`,
    words: `A check of the server ${name} (${[address, ...(system === undefined ? [] : [system])].join(', ')}), which sccode watches. No one is watching this run. ${found.join(' ')} Find out why by looking there; nothing can be changed in this run. End with the cause, what shows it, and what would mend it, for the person to decide.`,
  };
}

export function openServers(setup: ServersSetup): Servers {
  const { home, now } = setup;
  // A made-up ssh is for trying the app: it goes with a made-up person, whose settings are not those of this computer's.
  if (setup.ssh !== undefined && setup.person === undefined) throw new Error('another ssh is given, and not whose settings it reads');
  const person = setup.person ?? homedir();
  const paces = { near: NEAR_MS, far: FAR_MS, again: AGAIN_MS, lasts: LASTS_MS, ...setup.paces };
  /** What it takes to connect, made when there is the first to connect to. */
  let ground: Promise<{ readonly askpass: Askpass; readonly folder: string; readonly program: string; readonly programs: Readonly<Record<string, Program>>; readonly env: Environment; remove(): void }> | undefined;
  let standing: Awaited<NonNullable<typeof ground>> | undefined;
  let closed = false;
  let lookedAt = -Infinity;
  let problem = false;

  const time = (): number => now().getTime();
  let telling: ReturnType<typeof setTimeout> | undefined;
  const others = new Set<string>();
  /** Told each time one of them stands otherwise. */
  const waits = new Set<() => void>();
  const changed = (one?: Held): void => {
    for (const go of [...waits]) go();
    if (closed) return;
    if (one !== undefined) others.add(one.its.name);
    telling ??= setTimeout(() => {
      telling = undefined;
      const names = [...others].filter((name) => held.has(name));
      others.clear();
      setup.changed(names);
    }, 50);
    telling.unref();
  };

  const kept = (): KeptServer[] => {
    try {
      const all = readServers(home);
      problem = false;
      return all;
    } catch {
      // Not readable as the person left it: those known go on as they were.
      problem = true;
      return [...held.values()].map(({ its }) => its);
    }
  };

  interface Held {
    its: KeptServer;
    /** Those of its ports that stand open on this computer, by their number here. */
    readonly ports: Map<number, OpenedPort & { readonly place: Place }>;
    /** By its number, so what an old connection still says is passed over. */
    line: number;
    /** The name its connection is reached by for others: each has its own, and it stays as long as the connection. */
    shared?: string;
    dial?: Dial;
    alias: boolean;
    tries: number;
    /** How often a connection to it has ended, or did not come. */
    ends: number;
    again?: ReturnType<typeof setTimeout>;
    next?: ReturnType<typeof setTimeout>;
    step: ServerStep;
    by?: string;
    key?: HostKey;
    asks?: ServerAsks & { readonly settle: (value: string | undefined) => void };
    system?: string;
    /** It was found to run Windows: it is dialled as such from then on. */
    windows?: true;
    shell?: string;
    unread?: { readonly why: 'system' | 'rights'; readonly said: string };
    /** It answered last over this connection, though its state cannot be read. */
    there?: { readonly at: number; readonly ms: number };
    /** Where it is reached, by ssh's own word; and what it calls itself. */
    at?: string;
    own?: string;
    before?: { readonly look: Look; readonly at: number };
    last?: { readonly look: Look; readonly at: number; readonly busy: number; readonly net: { readonly down: number; readonly up: number }; readonly ms: number };
    /** What was read last, also once it is away. */
    stood?: { readonly look: Look; readonly busy: number };
    services?: { readonly list: readonly ServiceNow[]; readonly others: number };
    /** The ports its programs take connections at, as last read; `seeks`: they are to be read with the next look. */
    listens?: readonly Listening[];
    seeks?: true;
    /** When they were asked for last over this connection: not all of them may have answered. */
    sought?: number;
    /**
     * Since when each reading is over its line, and which that is; `long`: how long it was, less the time it was under it
     * meanwhile, up to when it was read last (`at`); whether that lasted, and whether it was told; `under`: since when it
     * is under it again, without a break.
     */
    over: Partial<Record<ServerReading, { readonly since: number; line: number; long: number; at: number; under?: number; lasted: boolean; told: boolean; most?: { readonly name: string; readonly of: number } }>>;
    /** What failed, since when, and whether that was told. */
    failed: Map<string, { readonly since: number; readonly of: 'service' | 'container'; told: boolean }>;
    /** `from`: when it was found to be gone, whatever the reason was then. */
    away?: { readonly since: number; readonly from: number; told: boolean; why: DialWhy; said: string };
    /** Since when it is watched again, where the person had paused that. */
    resumed?: number;
    quiet: boolean;
    log: ServerLog;
    /** The part of the day the log was last written in. */
    wrote: number;
  }
  const held = new Map<string, Held>();
  /** The one on its way in, not kept yet. */
  let coming: Held | undefined;
  /** What the person gave to get in, by where and what was asked, while sccode runs. */
  const given = new Map<string, string>();
  const askedAt = ({ its }: Held): string => `${shownAs(its)}\n`;
  const asked = (one: Held, prompt: Prompt): string => `${askedAt(one)}${prompt.kind}\n${prompt.text}`;
  const forget = (one: Held): void => {
    for (const key of [...given.keys()]) if (key.startsWith(askedAt(one))) given.delete(key);
  };
  let connections = 0;

  const openGround = () =>
    (ground ??= (async () => {
      const { folder, remove } = ownChannel(join(home.root, 'run'));
      try {
        const env = await setup.environment();
        const program = setup.ssh?.program ?? systemSsh(env);
        const askpass = await openAskpass(join(home.root, 'run'), { script: process.platform !== 'win32' || (setup.ssh === undefined && (await startsScripts(program))), env });
        // The two that go with it, from the same place.
        const besides = setup.ssh === undefined ? ['scp', 'sftp'].map((name) => [name, join(dirname(program), program.endsWith('.exe') ? `${name}.exe` : name)] as const).filter(([, path]) => existsSync(path)) : [];
        const programs = { ssh: { program, first: setup.ssh?.first ?? [] }, ...Object.fromEntries(besides.map(([name, path]) => [name, { program: path }])) };
        standing = { askpass, folder, program, programs, env, remove };
        writeConfig(folder);
        return standing;
      } catch (error) {
        remove();
        ground = undefined;
        throw error;
      }
    })());
  const configAt = (folder: string): string => join(folder, 'config');
  /** Where others go through the connection of one: a short name, for a socket's path may not be long. */
  const sharedOf = (folder: string, { shared }: Held): string | undefined => {
    if (process.platform === 'win32' || shared === undefined) return undefined;
    const path = join(folder, shared);
    // ssh adds 17 characters while it makes it; 104 is the most a socket's path may be on macOS.
    return Buffer.byteLength(path) > 84 ? undefined : path;
  };
  /** A folder of settings for each session that reaches them, with those it is joined to alone: an open connection is a way in that asks nothing. */
  const ways = new Set<{ readonly joined: Parameters<ServersForSessions['wayFor']>[0]; its?: { readonly folder: string; readonly way: Way } }>();
  let folders = 0;
  const writeSettings = (at: string, folder: string, those: readonly Held[]): void => {
    const reached: Reached[] = those.map((one) => {
      const shared = sharedOf(folder, one);
      const { name, to, port, key, jump } = one.its;
      return { name, to, ...(port === undefined ? {} : { port }), ...(key === undefined ? {} : { key }), ...(jump === undefined ? {} : { jump }), alias: one.alias, ...(shared === undefined ? {} : { shared }) };
    });
    // A command may read them as they change: never half of them.
    const partial = `${configAt(at)}.partial`;
    writeFileSync(partial, sshConfig(reached, person), { mode: 0o600 });
    renameOver(partial, configAt(at));
  };
  const writeWay = (folder: string, { joined, its }: Parameters<typeof ways.add>[0]): void => void (its !== undefined && writeSettings(its.folder, folder, [...held.values()].filter((one) => joined(one.its))));
  const writeConfig = (folder: string): void => {
    writeSettings(folder, folder, [...held.values(), ...(coming === undefined ? [] : [coming])]);
    for (const one of ways) {
      try {
        writeWay(folder, one);
      } catch {
        // Those of one session are no matter of the others', nor of the connection: they are as they were until the next time.
      }
    }
  };
  const rewrite = (): void => {
    try {
      if (standing !== undefined) writeConfig(standing.folder);
    } catch {
      // The next connection writes them again, and says why it cannot.
    }
  };

  const note = (one: Held, what: ServerNote): void => {
    one.log = withNote(one.log, what);
    if (one !== coming) writeLog(home, one.its.name, one.log);
  };
  const lineOf = (its: KeptServer, id: ServerReading): number => its.lines?.[id] ?? LINES[id];
  const sharesIn = ({ look, busy }: { readonly look: Look; readonly busy: number }): Readonly<Record<ServerReading, number>> => ({ cpu: busy, memory: look.memory.used / look.memory.all, disk: look.disk.used / look.disk.all });
  const shares = ({ last }: Pick<Held, 'last'>): Readonly<Record<ServerReading, number>> | undefined => (last === undefined ? undefined : sharesIn(last));

  /** What is wrong with it now and lasted long enough: what failed first, then what does not mend by itself. */
  const troubleOf = (one: Held): ServerTrouble | undefined => {
    const [failed] = one.failed;
    if (failed !== undefined) return { what: 'service', name: failed[0], of: failed[1].of, since: new Date(failed[1].since).toISOString() };
    const lasted = (['disk', 'memory', 'cpu'] as const).filter((id) => one.over[id]?.lasted === true);
    // One that is over its line now, before one that is under it again.
    const id = lasted.find((id) => one.over[id]!.under === undefined) ?? lasted[0];
    if (id === undefined) return undefined;
    const { since, under, most } = one.over[id]!;
    return { what: id, since: new Date(since).toISOString(), ...(under === undefined ? {} : { under: new Date(under).toISOString() }), ...(most === undefined ? {} : { most }) };
  };

  const news = (one: Held, what: ServerNews): void => {
    note(one, what);
    if (one === coming) return;
    if (!one.quiet) setup.news(one.its.name, what);
    if (what.kind !== 'away' && one.its.looks === true) checks(one, 'over');
  };
  /** The agent is given it to look into, so often a day at most. */
  const checks = (one: Held, about: 'over' | 'patrol'): string | undefined => {
    if (checksOn(one.log, dayHere(now())) >= CHECKS_A_DAY) return undefined;
    const session = setup.check?.(one.its, about);
    if (session !== undefined && about === 'over') note(one, { at: now().toISOString(), kind: 'check', session });
    return session;
  };

  /** The same was told within the hour. */
  const goesToAndFro = (one: Held, what: string, at: number, line?: number): boolean => one.log.notes.some((it) => ((it.kind === 'over' && it.what === what && it.line === line) || (it.kind === 'failed' && it.name === what)) && at - Date.parse(it.at) < LATELY_MS);
  /** Of a time without readings nothing is known: what was not told yet is timed anew after it, and so is how long one is under its line again. */
  const lapse = ({ over }: Held): void => {
    for (const id of READINGS) {
      if (over[id]?.told === true) delete over[id].under;
      else delete over[id];
    }
  };
  /** How long each reading is over its line now, and what of that is news. */
  const measure = (one: Held): void => {
    const is = shares(one);
    if (is === undefined || one.last === undefined) return;
    const at = one.last.at;
    for (const id of READINGS) {
      const line = lineOf(one.its, id);
      const was = one.over[id];
      if (is[id] < line) {
        if (was === undefined) continue;
        was.long -= at - was.at;
        was.at = at;
        was.under ??= at;
        // What lasted is well once it was under its line for as long, without a break; anything else once it was under it as long as over. Where the person has set another line, at once.
        if (was.line === line && (was.lasted ? at - was.under < paces.lasts[id] : was.long > 0)) continue;
        delete one.over[id];
        if (was.told) note(one, { at: new Date(at).toISOString(), kind: 'back', what: id, line: was.line, ms: at - was.since });
        continue;
      }
      const over = was ?? (one.over[id] = { since: at, line, long: 0, at, lasted: false, told: false });
      over.long += at - over.at;
      over.at = at;
      over.line = line;
      delete over.under;
      if (id !== 'disk') {
        const most = mostOf(id, one.before?.look, one.last.look);
        if (most !== undefined) over.most = most;
      }
      over.lasted ||= over.long >= paces.lasts[id];
      if (!over.lasted || over.told || (at - over.since < LATELY_LASTS_MS && goesToAndFro(one, id, at, line))) continue;
      over.told = true;
      news(one, { at: new Date(at).toISOString(), kind: 'over', what: id, line });
    }
  };
  const listen = (one: Held, list: readonly ServiceNow[], others: number, at: number): void => {
    one.services = { list, others };
    const ailing = list.filter(({ is }) => is === 'bad').map(({ name }) => name);
    // Those that were so when it was added, or when sccode last looked, are no news.
    const known = new Set(one.log.ailing ?? ailing);
    for (const { name, kind, is } of list) {
      if (is !== 'bad') continue;
      if (!one.failed.has(name)) {
        // Told of, and not well since: sccode was started again meanwhile, or did not watch.
        const before = known.has(name) ? one.log.notes.find((it) => (it.kind === 'failed' || it.kind === 'well') && it.name === name) : undefined;
        if (known.has(name) && before?.kind !== 'failed') continue;
        one.failed.set(name, { since: before === undefined ? at : Date.parse(before.at), of: kind, told: before !== undefined });
      }
      const failed = one.failed.get(name)!;
      if (failed.told || (at - failed.since < LATELY_LASTS_MS && goesToAndFro(one, name, at))) continue;
      failed.told = true;
      news(one, { at: new Date(at).toISOString(), kind: 'failed', name, of: kind });
    }
    for (const [name, { of, told }] of one.failed) {
      if (ailing.includes(name)) continue;
      one.failed.delete(name);
      if (told) note(one, { at: new Date(at).toISOString(), kind: 'well', name, of });
    }
    one.log = { ...one.log, ailing };
  };

  const isNear = (): boolean => time() - lookedAt < LOOKED_MS;
  /** It is read again after the while that holds now. */
  const later = (one: Held, ms = isNear() || one === coming ? paces.near : paces.far): void => {
    clearTimeout(one.next);
    one.next = setTimeout(() => ask(one), ms);
    one.next.unref();
  };
  const ask = (one: Held): void => {
    clearTimeout(one.next);
    const wanted: Wanted[] = [];
    if (one.sought === undefined || time() - one.sought >= SERVICES_MS - 1_000) {
      one.sought = time();
      wanted.push('s');
    }
    if (one.seeks === true) wanted.push('o');
    delete one.seeks;
    // Which program uses it is only asked for when that is a question.
    if (one.over.cpu !== undefined || one.over.memory !== undefined) wanted.push('p');
    one.dial?.look(wanted);
  };

  const heard = (one: Held, line: number, event: DialEvent): void => {
    if (closed || one.line !== line) return;
    switch (event.kind) {
      case 'reached':
        one.key = event.key;
        one.step = 'print';
        break;
      case 'in':
        one.by = event.by;
        one.step = 'read';
        delete one.asks;
        break;
      case 'at':
        if (event.ip === undefined) delete one.at;
        else one.at = event.ip;
        break;
      case 'ready':
        one.system = event.system;
        if (event.shell === undefined) delete one.shell;
        else one.shell = event.shell;
        if (event.unread === undefined) delete one.unread;
        else one.unread = event.unread;
        if (event.ip !== undefined) one.own = event.ip;
        one.tries = 0;
        delete one.before;
        delete one.sought;
        ask(one);
        return;
      case 'look': {
        const at = time();
        const { look } = event;
        const before = one.last === undefined ? one.before : { look: one.last.look, at: one.last.at };
        const busy = before === undefined ? undefined : busyBetween(before.look, look);
        if (look.listens !== undefined) one.listens = look.listens;
        if (look.services !== undefined) listen(one, look.services.list, look.services.others, at);
        one.before = before ?? { look, at };
        if (before === undefined || busy === undefined) {
          // The share of the processors is between two looks: the second follows at once.
          delete one.last;
          one.before = { look, at };
          return later(one, Math.min(1_000, paces.near));
        }
        const seconds = Math.max(0.001, (at - before.at) / 1000);
        // After a sleep the connection is most often gone: what counts is up to when that was found.
        const gone = one.log.last === undefined ? 0 : (one.away?.from ?? at) - Math.max(Date.parse(one.log.last), one.resumed ?? 0);
        if (gone > UNWATCHED_MS) note(one, { at: new Date(at).toISOString(), kind: 'unwatched', ms: gone });
        if (one.log.last !== undefined && at - Date.parse(one.log.last) > UNWATCHED_MS) lapse(one);
        one.before = before;
        one.last = { look, at, busy, ms: event.ms, net: { down: Math.max(0, (look.net.down - before.look.net.down) / seconds), up: Math.max(0, (look.net.up - before.look.net.up) / seconds) } };
        one.stood = { look, busy };
        isBack(one, at);
        if (one === coming && !settle(one)) return changed(one);
        one.log = withReading(one.log, new Date(at), shares(one)!);
        measure(one);
        if (troubleOf(one) === undefined) one.quiet = false;
        const part = Math.floor(at / PART_MS);
        if (part !== one.wrote) {
          one.wrote = part;
          writeLog(home, one.its.name, one.log);
        }
        later(one, one.seeks === true ? Math.min(1_000, paces.near) : undefined);
        break;
      }
      case 'there':
        one.there = { at: time(), ms: event.ms };
        isBack(one, one.there.at);
        if (one === coming && !settle(one)) return changed(one);
        later(one);
        break;
      case 'turn':
        if (event.windows) one.windows = true;
        else delete one.windows;
        void connect(one, true);
        return;
      case 'late':
        delete one.there;
        delete one.last;
        delete one.before;
        one.away = { ...(one.away ?? { since: time(), from: time(), told: false }), why: 'silent', said: '' };
        later(one, paces.far);
        awayFor(one);
        break;
      case 'ended': {
        clearTimeout(one.next);
        delete one.dial;
        delete one.asks;
        delete one.there;
        delete one.last;
        delete one.before;
        delete one.listens;
        delete one.seeks;
        lapse(one);
        one.ends += 1;
        one.step = 'net';
        if (event.why === 'denied') forget(one);
        const { away } = one;
        // While this computer was in no network nothing is known of the server: how long it is away begins after that.
        const anew = away === undefined || (away.why === 'offline' && event.why !== 'offline' && !away.told);
        one.away = { since: anew ? time() : away.since, from: away?.from ?? time(), told: away?.told === true, why: event.why, said: event.said };
        if (one !== coming && !STAYS.has(event.why)) {
          const wait = paces.again[Math.min(one.tries, paces.again.length - 1)]!;
          one.tries += 1;
          one.again = setTimeout(() => void connect(one), wait);
          one.again.unref();
        }
        awayFor(one);
      }
    }
    changed(one);
  };
  const isBack = (one: Held, at: number): void => {
    if (one.away === undefined) return;
    const { since, told } = one.away;
    delete one.away;
    if (told) note(one, { at: new Date(at).toISOString(), kind: 'again', ms: at - since });
  };
  /** One that cannot be reached is news once that lasts; not while this computer is in no network itself. */
  const awayFor = (one: Held): void => {
    if (one === coming || one.away === undefined || one.away.told || one.away.why === 'offline') return;
    if (time() - one.away.since < AWAY_MS && !STAYS.has(one.away.why)) return;
    one.away.told = true;
    news(one, { at: now().toISOString(), kind: 'away' });
    changed(one);
  };

  /** What ssh asks: what the person gave before, once for each connection; then they are asked. */
  const answering = (one: Held, line: number) => {
    const tried = new Set<string>();
    return (prompt: Prompt, key: HostKey | undefined): Promise<string | undefined> => {
      if (closed || one.line !== line) return Promise.resolve(undefined);
      // Its text names the host: one that is reached through another may ask for both.
      const about = asked(one, prompt);
      const had = given.get(about);
      if (had !== undefined && !tried.has(about)) {
        tried.add(about);
        return Promise.resolve(had);
      }
      const again = tried.has(about);
      tried.add(about);
      given.delete(about);
      if (prompt.kind !== 'print') one.step = 'login';
      return new Promise((done) => {
        one.asks = {
          kind: prompt.kind,
          text: prompt.text,
          ...(prompt.kind !== 'print' || (key ?? one.key) === undefined ? {} : { key: key ?? one.key! }),
          ...(again ? { again } : {}),
          settle: (value) => {
            delete one.asks;
            // A code is good once.
            if (value !== undefined && (prompt.kind === 'password' || prompt.kind === 'phrase')) given.set(about, value);
            done(value);
            changed(one);
          },
        };
        changed(one);
      });
    };
  };

  /** `turned`: the connection before found out what it runs. */
  async function connect(one: Held, turned = false): Promise<void> {
    clearTimeout(one.again);
    one.dial?.close();
    one.asks?.settle(undefined);
    const line = (one.line += 1);
    one.step = 'net';
    let at: Awaited<ReturnType<typeof openGround>>;
    try {
      at = await openGround();
      if (closed || one.line !== line) return;
      one.shared = `c${String((connections += 1))}`;
      writeConfig(at.folder);
    } catch (error) {
      return heard(one, line, { kind: 'ended', why: 'other', said: error instanceof Error ? error.message : String(error) });
    }
    const shared = sharedOf(at.folder, one);
    one.dial = dial({
      ssh: at.program,
      ...(setup.ssh === undefined ? {} : { first: setup.ssh.first }),
      name: one.its.name,
      config: configAt(at.folder),
      ...(one.windows === undefined ? {} : { windows: one.windows }),
      sure: turned,
      ...(shared === undefined ? {} : { shared }),
      env: at.env,
      askpass: at.askpass,
      answer: answering(one, line),
      heard: (event) => heard(one, line, event),
    });
    changed(one);
  }

  /** Until one that is to be worked on is reached. One the person has not watched is reached by each command for itself. */
  const reached = async (one: Held): Promise<void> => {
    if (one.its.paused !== undefined) return;
    const said = (): string => (one.away === undefined ? 'it does not answer' : [AWAY[one.away.why], one.away.said].filter((words) => words !== undefined && words !== '').join('; ') || 'ssh did not say why');
    if (one.away !== undefined && STAYS.has(one.away.why)) throw new FarError('gone', said());
    const { ends } = one;
    const until = Date.now() + COMES_MS;
    // It waits for its next try: that is now.
    if (one.dial === undefined) void connect(one);
    while (one.dial === undefined || one.step !== 'read') {
      if (closed || held.get(one.its.name) !== one) throw new FarError('gone', 'it is not there any more');
      if (one.ends !== ends) throw new FarError('gone', said());
      const left = until - Date.now();
      if (left <= 0) {
        if (one.asks === undefined) return;
        throw new FarError('gone', 'it asks for something to sign in, which the person has not given yet; the SSH page of the window has the question');
      }
      await new Promise<void>((done) => {
        const over = (): void => {
          clearTimeout(timer);
          waits.delete(over);
          done();
        };
        const timer = setTimeout(over, left);
        waits.add(over);
      });
    }
  };
  /** Until others can go through its connection: ssh opens that way a moment after it says that it is in. Whether they can. */
  const open = async (one: Held, folder: string): Promise<boolean> => {
    const path = one.dial === undefined ? undefined : sharedOf(folder, one);
    for (let n = 0; path !== undefined && n < 100 && one.dial !== undefined && !existsSync(path); n += 1) await new Promise((done) => setTimeout(done, 20));
    return path !== undefined && existsSync(path);
  };
  /** What stands for each of them where projects lie on it. */
  const machines = new Map<string, FarMachine>();
  const heldAs = (which: FarServer): Held | undefined => [...held.values()].find(({ its }) => sameServer(which, { ...its, server: its.name }));
  const machineOf = ({ server, added, to, port }: FarServer): FarMachine => {
    const key = JSON.stringify([server, added, to, port ?? 22]);
    const had = machines.get(key);
    if (had !== undefined) return had;
    const made = farMachine(server, async (before, after) => {
      const one = heldAs({ server, added, to, ...(port === undefined ? {} : { port }) });
      if (one === undefined) throw new FarError('gone', 'it is not among the servers of sccode any more');
      await reached(one);
      // Its ports are reached as any other's.
      if (one.windows !== undefined && before[0] !== '-W') throw new FarError('unsupported', 'it runs Windows, where sccode does not work in a project yet');
      const at = await openGround();
      const alone = !(await open(one, at.folder));
      // Where the connection cannot be shared each signs in for itself, with what the person gave before.
      const tried = new Set<string>();
      const answers = at.askpass.for((prompt) => {
        const about = asked(one, prompt);
        const again = tried.has(about);
        tried.add(about);
        return Promise.resolve(again ? undefined : given.get(about));
      });
      return { argv: [at.program, ...(setup.ssh?.first ?? []), '-F', configAt(at.folder), '-T', '-x', ...FOR_OURS.flatMap((option) => ['-o', option]), ...before, '--', one.its.name, ...after], env: { ...at.env, ...answers.env }, done: answers.done, alone };
    });
    machines.set(key, made);
    return made;
  };
  const farOf = ({ its }: Held): FarServer => ({ server: its.name, added: its.added, to: its.to, ...(its.port === undefined ? {} : { port: its.port }) });
  /** What else than `localhost` it is there. */
  const itselfOf = (one: Held): readonly string[] => [one.its.name, ...[ipsOf(one).inner ?? []].flat()];
  const closePorts = ({ ports }: Held): void => {
    for (const { close } of ports.values()) close();
    ports.clear();
  };
  /** Under way, so that a port asked for twice at once is opened once. */
  const opening = new Map<string, Promise<number>>();
  const openOn = (one: Held, place: Place): Promise<number> => {
    const had = [...one.ports.values()].find((its) => its.place.host === place.host && its.place.port === place.port);
    if (had !== undefined) return Promise.resolve(had.here);
    const name = JSON.stringify([one.its.name, place]);
    const comes =
      opening.get(name) ??
      (async () => {
        // Which machine it is, is asked at each connection: its address may be changed while the port stands open.
        const its = await openPort({ join: (to, socket) => machineOf(farOf(one)).ports.join(to, socket) }, place);
        if (closed || held.get(one.its.name) !== one) {
          its.close();
          throw new Error(`there is no server ${one.its.name}`);
        }
        one.ports.set(its.here, { ...its, place });
        changed(one);
        return its.here;
      })().finally(() => opening.delete(name));
    opening.set(name, comes);
    return comes;
  };
  /** Those of this one, where it is another machine from now on, or none. */
  const anew = ({ its }: Held): void => {
    for (const [key, machine] of machines) if ((JSON.parse(key) as [string])[0] === its.name) machine.anew();
  };

  const newOne = (its: KeptServer, alias: boolean, log: ServerLog): Held => ({ its, ports: new Map(), alias, line: 0, tries: 0, ends: 0, step: 'net', over: {}, failed: new Map(), quiet: false, log, wrote: 0 });
  /** `atOnce`: what sessions have under way there ends as well. */
  const stop = (one: Held, atOnce = false): void => {
    one.line += 1;
    clearTimeout(one.again);
    clearTimeout(one.next);
    one.asks?.settle(undefined);
    one.dial?.close(atOnce);
    delete one.dial;
    delete one.there;
    delete one.last;
    delete one.before;
    delete one.away;
    delete one.by;
    one.over = {};
    one.failed.clear();
    one.step = 'net';
  };
  /** The one on its way in was read: it is one of them from now on; false: it could not be kept. */
  const settle = (one: Held): boolean => {
    try {
      const why = addServer(home, one.its);
      coming = undefined;
      if (why !== undefined) return stop(one), false;
    } catch (error) {
      // The file is not as it can be read, or the disk is full: said where it was added, to be tried again.
      stop(one);
      one.step = 'read';
      one.away = { since: time(), from: time(), told: false, why: 'other', said: error instanceof Error ? error.message : String(error) };
      return false;
    }
    held.set(one.its.name, one);
    note(one, { at: now().toISOString(), kind: 'added' });
    rewrite();
    return true;
  };

  /** Those the file has are held, and no others: also when the person changed it by hand. */
  const follow = (): void => {
    const all = kept();
    const names = new Set(all.map(({ name }) => name));
    for (const [name, one] of held) {
      if (names.has(name)) continue;
      stop(one);
      anew(one);
      held.delete(name);
    }
    const aliases = all.some(({ to, name }) => to === name) ? new Set(knownHosts(person).map(({ name }) => name)) : new Set<string>();
    for (const its of all) {
      const had = held.get(its.name);
      const alias = its.to === its.name && its.port === undefined && aliases.has(its.name);
      if (had === undefined) {
        const one = newOne(its, alias, readLog(home, its.name));
        held.set(its.name, one);
        // Not watched, it can be worked on all the same.
        if (its.paused === undefined) void connect(one);
        else void openGround().catch(() => undefined);
      } else {
        const moved = had.its.to !== its.to || had.its.port !== its.port || had.its.jump !== its.jump;
        // The same machine, signed in to otherwise.
        const rekeyed = had.its.key !== its.key;
        const [was, is] = [had.its.paused !== undefined, its.paused !== undefined];
        const paused = Date.parse(had.its.paused ?? '');
        if (moved) {
          // Another machine, for all that is known: what was read and given there was of the one before. What happened to it stays.
          forget(had);
          stop(had);
          anew(had);
          for (const key of ['at', 'own', 'system', 'windows', 'shell', 'unread', 'key', 'stood', 'services'] as const) delete had[key];
          const { parts: _parts, last: _last, ailing: _ailing, ...log } = had.log;
          had.log = { ...NO_LOG, ...log };
        }
        had.its = its;
        had.alias = alias;
        if (was && !is) {
          had.resumed = time();
          const ms = had.resumed - paused;
          if (ms > UNWATCHED_MS) note(had, { at: now().toISOString(), kind: 'unwatched', ms, paused: true });
        }
        if (is && !was) stop(had);
        else if (!is && (was || moved || rekeyed)) {
          stop(had);
          void connect(had);
        } else if (moved || rekeyed) rewrite();
      }
    }
  };

  /** The address it is known by: as the person wrote it, else where ssh got to, else what it calls itself. */
  const ipsOf = ({ its, alias, at, own }: Held): Pick<ServerView, 'ip' | 'inner'> => {
    const written = alias ? '' : its.to.slice(its.to.lastIndexOf('@') + 1);
    const ip = isIP(written) > 0 ? written : at !== undefined && !isStandIn(at) ? at : own;
    return { ...(ip === undefined ? {} : { ip }), ...(own === undefined || own === ip || !isInner(own) ? {} : { inner: own }) };
  };
  /** Let in by what the person typed, where a second connection cannot go through the first. */
  const apartNow = ({ by }: Held): boolean => process.platform === 'win32' && by !== undefined && by !== 'publickey';
  const viewOf = (one: Held): ServerView => {
    const { its, last, there, away, services, asks, stood, unread } = one;
    const is = stood === undefined ? undefined : sharesIn(stood);
    const trouble = troubleOf(one);
    const state = its.paused !== undefined ? 'off' : away !== undefined ? 'away' : last === undefined && there === undefined ? 'comes' : trouble !== undefined ? 'over' : 'ok';
    const its_ = (id: ServerReading): Pick<ReadingView, 'used' | 'all' | 'at'> => (stood === undefined || id === 'cpu' ? {} : id === 'memory' ? stood.look.memory : stood.look.disk);
    const parts = one.log.parts.at(-1);
    return {
      name: its.name,
      address: shownAs(its),
      ...(its.key === undefined ? {} : { key: its.key }),
      ...(its.jump === undefined ? {} : { jump: its.jump }),
      ...ipsOf(one),
      ...(one.system === undefined ? {} : { system: one.system }),
      ...(unread === undefined ? {} : { unread: unread.why, ...(unread.said === '' || away !== undefined ? {} : { said: unread.said }) }),
      ...(stood === undefined ? {} : { cores: stood.look.cores }),
      ...(there === undefined ? {} : { delay: there.ms }),
      ...(last === undefined ? {} : { up: last.look.up, delay: last.ms, net: last.net }),
      state,
      ...(away === undefined ? {} : { since: new Date(away.since).toISOString(), why: away.why, ...(away.said === '' ? {} : { said: away.said }) }),
      ...(state === 'away' || state === 'comes' ? { step: one.step } : {}),
      ...(one.by === undefined ? {} : { by: one.by }),
      ...(asks === undefined ? {} : { asks: { kind: asks.kind, text: asks.text, ...(asks.key === undefined ? {} : { key: asks.key }), ...(asks.again === undefined ? {} : { again: asks.again }) } }),
      ...(trouble === undefined ? {} : { trouble }),
      ...(one.quiet ? { quiet: true } : {}),
      // While it cannot be read, as it was last.
      readings: is === undefined && parts === undefined ? [] : READINGS.map((id) => ({ id, of: is?.[id] ?? parts!.sums[id] / parts!.count, line: lineOf(its, id), ...its_(id), past: dayOf(one.log, id, now()) })),
      services: services?.list ?? [],
      others: services?.others ?? 0,
      notes: one.log.notes,
      ...(its.patrol === undefined ? {} : { patrol: its.patrol }),
      looks: its.looks === true,
      projects: its.projects ?? [],
      ...(one.ports.size === 0 ? {} : { ports: [...one.ports.values()].map(({ place, here }) => ({ port: place.port, here })) }),
      ...(one.listens === undefined ? {} : { listens: one.listens }),
      ...(apartNow(one) ? { apart: true } : {}),
    };
  };

  /** Looked through at its time, once a day: by the program first; the agent is given it only when something is found. */
  const patrol = (one: Held, at: Date): void => {
    const { patrol: due, paused } = one.its;
    if (due === undefined || paused !== undefined) return;
    const today = dayHere(at);
    if (one.log.patrolled === today) return;
    const [hour, minute] = due.split(':').map(Number);
    const begins = new Date(at);
    begins.setHours(hour!, minute!, 0, 0);
    if (at < begins) return;
    if (at.getTime() - begins.getTime() > PATROL_LATE_MS) {
      one.log = { ...one.log, patrolled: today };
      return;
    }
    // Not reached yet: a little later, or it is away and that is what is found.
    if (one.last === undefined && one.away?.told !== true) return;
    const needs = one.last === undefined ? 1 : READINGS.filter((id) => shares(one)![id] >= lineOf(one.its, id)).length + (one.services?.list.filter(({ is }) => is === 'bad').length ?? 0);
    one.log = { ...one.log, patrolled: today };
    const session = needs === 0 || one.last === undefined ? undefined : checks(one, 'patrol');
    note(one, { at: at.toISOString(), kind: 'patrol', needs, ...(session === undefined ? {} : { session }) });
    changed(one);
  };

  const must = (name: string): Held => {
    const one = held.get(name);
    if (one === undefined) throw new Error(`there is no server ${name}`);
    return one;
  };
  /** The one of them, but for the one of this name, that is at this address, also where one of the two is a name in the person's settings for ssh. */
  const oneAt = (address: Address, but?: string): Held | undefined => {
    const known = knownHosts(person);
    const whole = (its: Address): string => shownAs((its.port === undefined ? known.find(({ name }) => name === its.to) : undefined) ?? its);
    return [...held.values()].find(({ its }) => its.name !== but && whole(its) === whole(address));
  };
  /** The file of the key: the one typed with the address when it is there, else the one that was chosen. */
  const keyOf = ({ key }: Typed, chosen: string | undefined): string | 'none' | undefined => {
    const all = [key, chosen].filter((one) => one !== undefined);
    return all.length === 0 ? undefined : (all.map((one) => keyFile(one, person)).find((path) => path !== undefined) ?? 'none');
  };
  const set = (name: string, { to, lines, key, ...more }: ServerPatch): NotTaken | undefined => {
    // An address as the person types it, with its port; of the lines, those that are told are other than they were.
    const address = to === undefined || to === null ? undefined : addressIn(to);
    if (to !== undefined && address === undefined) return 'address';
    if (address !== undefined && oneAt(address, name) !== undefined) return 'there';
    const its = keyOf(address ?? { to: '' }, key ?? undefined);
    if (its === 'none') return 'key';
    const patch: ServerPatch = { ...more, ...(its !== undefined ? { key: its } : key === null ? { key } : {}), ...(address === undefined ? {} : { to: address.to, port: address.port ?? null, jump: address.jump ?? null }), ...(lines === undefined ? {} : { lines: lines === null ? null : { ...held.get(name)?.its.lines, ...lines } }) };
    if (!changeServer(home, name, patch)) throw new Error(`there is no server ${name}`);
    follow();
    const one = held.get(name);
    // Another line holds for what was read last.
    if (one !== undefined && patch.lines !== undefined) measure(one);
    changed(one);
    return undefined;
  };
  follow();

  /** What was typed or chosen, as it would be kept, or why not. */
  const asKept = (typed: string, its?: true, chosen?: string): { readonly not: NotTaken; readonly there?: string } | { readonly server: Omit<KeptServer, 'added'>; readonly alias: boolean } => {
    const known = its === undefined ? undefined : knownHosts(person).find(({ name }) => name === typed);
    const address: Typed | undefined = known !== undefined ? { to: known.name } : its === undefined ? addressIn(typed) : undefined;
    if (address === undefined) return { not: 'address' };
    const there = oneAt(address);
    if (there !== undefined) return { not: 'there', there: there.its.name };
    const key = keyOf(address, chosen);
    if (key === 'none') return { not: 'key' };
    // A name of the person's own settings typed by hand means what it means to them.
    const alias = known !== undefined || (address.port === undefined && knownHosts(person).some(({ name }) => name === address.to));
    const name = alias ? address.to : nameFor(address.to, [...held.keys()]);
    if (!isServerName(name)) return { not: 'address' };
    if (held.has(name)) return { not: 'there', there: name };
    const { key: _typed, ...way } = address;
    return { server: { name, ...way, ...(key === undefined ? {} : { key }) }, alias };
  };
  /** Its way in begins, in place of one that was on it. */
  const comes = ({ server, alias }: { readonly server: Omit<KeptServer, 'added'>; readonly alias: boolean }): Held => {
    if (coming !== undefined) stop(coming);
    const one = (coming = newOne({ ...server, added: now().toISOString() }, alias, NO_LOG));
    void connect(one);
    changed();
    return one;
  };
  const leave = (): void => {
    if (coming !== undefined) {
      stop(coming);
      forget(coming);
    }
    coming = undefined;
    changed();
  };
  /** The one that words of the agent's mean: by its name, or by its address, with or without who signs in. */
  const namedBy = (typed: string): string | undefined => {
    if (held.has(typed)) return typed;
    const address = addressIn(typed);
    if (address === undefined || address.to.includes('@')) return undefined;
    const its = [...held.values()].filter(({ its: { to, port } }) => to.slice(to.lastIndexOf('@') + 1) === address.to && (port ?? 22) === (address.port ?? 22));
    return its.length === 1 ? its[0]!.its.name : undefined;
  };
  const asksOf = ({ kind, text, key, again }: ServerAsks): ServerAsks => ({ kind, text, ...(key === undefined ? {} : { key }), ...(again === undefined ? {} : { again }) });

  return {
    list: () => [...held.values()].map(viewOf),
    one: (name) => (held.has(name) ? viewOf(held.get(name)!) : undefined),
    coming() {
      if (coming === undefined) return undefined;
      const { its, step, by, system, asks, away } = coming;
      return {
        name: its.name,
        address: shownAs(its),
        ...(its.key === undefined ? {} : { key: its.key }),
        step,
        ...(by === undefined ? {} : { by }),
        ...(system === undefined ? {} : { system }),
        ...(asks === undefined ? {} : { asks: asksOf(asks) }),
        ...(away === undefined ? {} : { why: away.why, ...(away.said === '' ? {} : { said: away.said }) }),
      };
    },
    near() {
      const was = isNear();
      lookedAt = time();
      if (was) return;
      for (const one of held.values()) {
        const at = one.last?.at ?? one.there?.at;
        if (one.dial === undefined || at === undefined) continue;
        if (time() - at >= paces.near) ask(one);
        else later(one, paces.near);
      }
    },
    known() {
      const unlisted = isUnlisted(home);
      return knownHosts(person).filter((host) => !unlisted(host) && ![...held.values()].some(({ its }) => its.name === host.name || (its.to === host.to && its.port === host.port)));
    },
    unlist(name, out) {
      const host = knownHosts(person).find((one) => one.name === name);
      if (host !== undefined) setUnlisted(home, host, out);
    },
    add(typed, its, chosen) {
      const what = asKept(typed, its, chosen);
      if ('not' in what) return what.not;
      comes(what);
      return undefined;
    },
    answer(server, value) {
      (server === undefined ? coming : held.get(server))?.asks?.settle(value);
    },
    leave,
    change: set,
    works(name, project, does = true) {
      const one = held.get(name);
      const had = one?.its.projects ?? [];
      if (one === undefined || (does ? had[0] === project : !had.includes(project))) return;
      const others = had.filter((other) => other !== project);
      set(name, { projects: does ? [project, ...others] : others });
    },
    hush(name) {
      must(name).quiet = true;
      changed(must(name));
    },
    listens(name) {
      const one = must(name);
      one.seeks = true;
      // Not so soon after another that the share of the processors between the two would say nothing.
      if (one.dial !== undefined) later(one, Math.max(0, Math.min(1_000, paces.near) - (time() - (one.last?.at ?? 0))));
    },
    retry(name) {
      const one = must(name);
      one.tries = 0;
      void connect(one);
      changed(one);
    },
    checked(name, session) {
      const one = must(name);
      note(one, { at: now().toISOString(), kind: 'check', session });
      changed(one);
    },
    remove(name) {
      const one = must(name);
      removeServer(home, name);
      stop(one, true);
      anew(one);
      closePorts(one);
      held.delete(name);
      forget(one);
      dropLog(home, name);
      rewrite();
      changed();
    },
    beat(at) {
      follow();
      for (const one of held.values()) {
        awayFor(one);
        patrol(one, at);
      }
      if (problem) changed();
    },
    reach() {
      return standing === undefined || held.size === 0 ? undefined : { program: standing.program, first: setup.ssh?.first ?? [], config: configAt(standing.folder) };
    },
    far(name) {
      const one = held.get(name);
      return one === undefined ? undefined : farOf(one);
    },
    openPort: (name, port) => openOn(must(name), { host: 'localhost', port }),
    async openHere(name, address) {
      const one = must(name);
      const url = new URL(address);
      const host = /^https?:$/.test(url.protocol) ? thereAs(url.hostname, itselfOf(one)) : undefined;
      if (host === undefined) return address;
      const here = await openOn(one, { host, port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80) });
      url.hostname = 'localhost';
      url.port = String(here);
      return url.href;
    },
    closePort(name, here) {
      const one = must(name);
      one.ports.get(here)?.close();
      if (one.ports.delete(here)) changed(one);
    },
    isUp(which) {
      const one = heldAs(which);
      return one?.dial !== undefined && one.step === 'read';
    },
    terminal(which, command) {
      const one = typeof which === 'string' ? held.get(which) : heldAs(which);
      return one === undefined || standing === undefined ? undefined : [standing.program, ...(setup.ssh?.first ?? []), '-F', configAt(standing.folder), '-t', one.its.name, ...(command === undefined ? [] : [command])];
    },
    forSessions: {
      keys: () => [...held.values(), ...(coming === undefined ? [] : [coming])].flatMap(({ its: { key } }) => (key === undefined || holdsKeys(key) ? [] : [key])),
      all() {
        if (held.size === 0) return [];
        const theirs = knownHosts(person);
        return [...held.values()].map((one) => {
          const { its, alias } = one;
          const bare = (to: string): string => to.slice(to.lastIndexOf('@') + 1);
          const own = alias ? theirs.find(({ name }) => name === its.name) : undefined;
          const itself = bare(own?.to ?? its.to);
          const port = own?.port ?? its.port;
          const hosts = [...new Set([itself, ...theirs.filter(({ to, port }) => bare(to) === itself && (alias || (port ?? 22) === (its.port ?? 22))).map(({ name }) => name)])].filter((host) => host !== its.name);
          return { name: its.name, address: shownAs(its), added: its.added, hosts, ...(port === undefined ? {} : { port }), ...(its.key === undefined ? {} : { key: its.key }), ...(its.projects === undefined ? {} : { projects: its.projects }), ...(one.system === undefined ? {} : { system: one.system }), ...(one.windows === undefined ? {} : { windows: true, ...(one.shell === undefined ? {} : { shell: one.shell }) }), ...(apartNow(one) ? { apart: true } : {}) };
        });
      },
      machine: machineOf,
      itself(which) {
        const one = heldAs(which);
        return one === undefined ? [which.server] : itselfOf(one);
      },
      stand: () => [...held.values()].map(viewOf),
      meant(typed, key) {
        const named = namedBy(typed);
        if (named !== undefined) return { there: named };
        const what = asKept(typed, undefined, key);
        if (!('not' in what)) return { name: what.server.name, address: shownAs(what.server), ...(what.server.key === undefined ? {} : { key: what.server.key }) };
        return what.not === 'there' ? { there: what.there! } : { not: what.not };
      },
      enter(typed, { key, signal, ask }) {
        const what = asKept(typed, undefined, key);
        if ('not' in what) return Promise.resolve({ why: what.not === 'there' ? 'it is there already' : what.not === 'key' ? 'there is no such file of a key' : 'it is no address ssh takes' });
        // One the person is adding in the window is theirs to finish.
        if (coming !== undefined && coming.away === undefined) return Promise.resolve({ why: `another one, ${coming.its.name}, is being added now` });
        const one = comes(what);
        return new Promise((done) => {
          let put: { readonly asks: ServerAsks; readonly over: AbortController } | undefined;
          const over = (came: { readonly name: string } | { readonly why: string; readonly said?: string }): void => {
            waits.delete(look);
            signal.removeEventListener('abort', stopped);
            put?.over.abort();
            // Nothing is left on the page of one that did not come: why is said in the session.
            if ('why' in came && coming === one) leave();
            done(came);
          };
          const stopped = (): void => over({ why: 'stopped' });
          const look = (): void => {
            if (put !== undefined && one.asks !== put.asks) {
              put.over.abort();
              put = undefined;
            }
            if (held.get(one.its.name) === one) return over({ name: one.its.name });
            if (closed || (coming !== one && one.away === undefined)) return over({ why: 'it was given up before it had come in' });
            if (one.away !== undefined && one.dial === undefined) return over({ why: AWAY[one.away.why] ?? 'the connection did not come about', ...(one.away.said === '' ? {} : { said: one.away.said }) });
            const { asks } = one;
            if (asks === undefined || put !== undefined) return;
            const its = (put = { asks, over: new AbortController() });
            void ask({ name: one.its.name, address: shownAs(one.its), asks: asksOf(asks) }, its.over.signal).then((value) => {
              if (one.asks !== asks) return;
              if (typeof value === 'string') return asks.settle(value);
              over({ why: value === null ? `the person did not ${asks.kind === 'print' ? 'accept its key' : 'give what it asks for to sign in'}` : 'it asks for what only the person can give, and no one is there to be asked' });
            });
          };
          waits.add(look);
          signal.addEventListener('abort', stopped, { once: true });
          if (signal.aborted) stopped();
          else look();
        });
      },
      wayFor(joined) {
        const one: Parameters<typeof ways.add>[0] = { joined };
        ways.add(one);
        const drop = (): void => {
          const { its } = one;
          delete one.its;
          try {
            if (its !== undefined) rmSync(its.folder, { recursive: true, force: true });
          } catch {
            // One of its programs runs still, and Windows keeps it: it goes with all the others when sccode ends.
          }
        };
        return {
          way() {
            if (one.its === undefined && held.size > 0 && standing !== undefined && ways.has(one)) {
              const folder = join(standing.folder, `s${String((folders += 1))}`);
              const its = { folder, way: wayTo(folder, configAt(folder), standing.programs) };
              writeWay(standing.folder, { joined, its });
              one.its = its;
            }
            return one.its?.way;
          },
          changed() {
            try {
              if (standing !== undefined) writeWay(standing.folder, one);
            } catch {
              // It reaches none now, rather than one it has left; the next command makes them anew.
              drop();
            }
          },
          close() {
            ways.delete(one);
            drop();
          },
        };
      },
    },
    close() {
      closed = true;
      clearTimeout(telling);
      for (const go of [...waits]) go();
      for (const machine of machines.values()) machine.close();
      for (const one of [...held.values(), ...(coming === undefined ? [] : [coming])]) {
        if (one !== coming) writeLog(home, one.its.name, one.log);
        closePorts(one);
        stop(one, true);
      }
      void ground?.then((at) => {
        at.askpass.close();
        at.remove();
      }, () => undefined);
    },
  };
}
