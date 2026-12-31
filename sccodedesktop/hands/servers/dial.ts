/**
 * One connection to a server, held open for as long as it is watched: ssh with the shell that reads how it stands
 * (`look.ts`). What ssh says while it signs in is read, so it can be told how far it is, and why it came to nothing.
 * It ends with this process: its input closes, and the shell on the server comes to its end.
 *
 * Which shell that is has to be said before the way in is open. A server's first words to ssh tell when it runs
 * Windows: where it was taken for another, or the other way about, that is told (`turn`), to be dialled anew.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

import { UNSAID, type Answering, type Askpass, type Prompt } from './askpass.ts';
import { greetingOf, lookScript, readLook, type Greeting, type Look, type Wanted } from './look.ts';
import { lookOnWindows, WINDOWS_READER, windowsScript } from './lookwindows.ts';

/**
 * Why there is no connection. `ssh`: this computer has no ssh; `offline`: it is in no network; `name`: no such address;
 * `route`, `timeout`, `refused`, `closed`: how far it got; `changed`: the server shows another key than it did;
 * `declined`: the person did not take its key; `denied`: it did not let them in; `lost`: it was there and is not now;
 * `silent`: it let them in, and nothing came.
 */
export type DialWhy = 'ssh' | 'key' | 'offline' | 'name' | 'route' | 'timeout' | 'refused' | 'closed' | 'changed' | 'declined' | 'denied' | 'lost' | 'silent' | 'other';

/** The key a server shows: its kind and its print, `ED25519` and `SHA256:…`. */
export interface HostKey {
  readonly kind: string;
  readonly print: string;
}

export type DialEvent =
  /** It answers: there is a machine there, with this key. */
  | { readonly kind: 'reached'; readonly key: HostKey }
  /** It let them in; `by`: `publickey`, `password`. */
  | { readonly kind: 'in'; readonly by: string }
  /** The address it is reached at from here; none where another host or program goes there. */
  | { readonly kind: 'at'; readonly ip?: string }
  | ({ readonly kind: 'ready' } & Greeting)
  /** One look; `ms`: how long the way there and back took. */
  | { readonly kind: 'look'; readonly look: Look; readonly ms: number }
  /** The same of one whose state cannot be read (`unread`): it is there. */
  | { readonly kind: 'there'; readonly ms: number }
  /** It runs Windows, or does not, and was dialled as the other: this connection is over, and no reason to tell of. */
  | { readonly kind: 'turn'; readonly windows: boolean }
  /** It is there, but did not say in time how it stands, or not all of it. The connection stays, and may yet tell. */
  | { readonly kind: 'late' }
  | { readonly kind: 'ended'; readonly why: DialWhy; readonly said: string };

export interface Dial {
  /** How it stands now; one asked for while another is under way is that one, with what it wants beside. */
  look(wanted?: readonly Wanted[]): void;
  /** What goes through it goes on to its end; `atOnce`: that ends too. */
  close(atOnce?: boolean): void;
}

export interface DialSetup {
  readonly ssh: string;
  /** Between the program and what it is given: for trying the app. */
  readonly first?: readonly string[];
  /** The name it is reached by in `config`. */
  readonly name: string;
  readonly config: string;
  /** What it is taken to run; `sure`: found out by the connection before, and not to be turned about again. */
  readonly windows?: boolean;
  readonly sure?: boolean;
  /** Where others may go through this connection; not on Windows, whose ssh cannot. */
  readonly shared?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly askpass: Askpass;
  /** What ssh asks; `key`: what the server showed, when it is asked about. */
  readonly answer: (prompt: Prompt, key: HostKey | undefined) => Promise<string | undefined>;
  readonly heard: (event: DialEvent) => void;
  /** How long a look may take, and the first word after the way in is open. */
  readonly patienceMs?: number;
}

/** Whether this computer is in any network now. */
export const inNetwork = (faces = networkInterfaces()): boolean => Object.values(faces).some((all) => all?.some(({ internal, address }) => !internal && !/^(?:fe80:|169\.254\.)/i.test(address)) === true);

/** Why ssh ended, by what it said; `said`: its last words that are not only its own account of what it does. */
export function whyEnded(stderr: string, { isIn, online = inNetwork }: { readonly isIn: boolean; readonly online?: () => boolean }): { readonly why: DialWhy; readonly said: string } {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() !== '' && !/^(?:debug\d:|OpenSSH_|Authenticated to|Transferred:|Bytes per second:|Warning: Permanently added)/.test(line));
  const said = lines.slice(-3).join('\n').slice(-600);
  const has = (pattern: RegExp): boolean => lines.some((line) => pattern.test(line));
  const why = (): DialWhy => {
    if (has(/HOST IDENTIFICATION HAS CHANGED/)) return 'changed';
    // It went on without an answer nobody was asked for.
    if (!isIn && lines.includes(UNSAID)) return 'other';
    if (has(/Host key verification failed/)) return 'declined';
    // Said before the refusal it leads to.
    if (has(/UNPROTECTED PRIVATE KEY FILE|^Load key .*: bad permissions/i) && has(/Permission denied \(|No supported authentication methods/)) return 'key';
    if (has(/Permission denied \(|Too many authentication failures|No supported authentication methods/)) return 'denied';
    if (isIn) return 'lost';
    if (!online()) return 'offline';
    if (has(/Could not resolve hostname|Name or service not known|nodename nor servname/i)) return 'name';
    if (has(/No route to host|Network is unreachable|Host is down/i)) return 'route';
    if (has(/timed out/i)) return 'timeout';
    if (has(/Connection refused/i)) return 'refused';
    if (has(/Connection (?:closed|reset)|kex_exchange_identification|Broken pipe/i)) return 'closed';
    return 'other';
  };
  const is = why();
  // Which file it is has to be known to put it right.
  return { why: is, said: is === 'key' ? lines.filter((line) => /^Load key |Permission denied \(/.test(line)).slice(-3).join('\n') : said };
}

/** How the ssh services made for Windows call themselves. */
const FOR_WINDOWS = /for_Windows|WinSSHD|Bitvise/i;

const LOOK_MS = 20_000;
/** With no answer for so long after that, the shell there is taken to be stuck, and another connection is made. */
const STUCK_MS = 10 * 60_000;
/** What is kept of what ssh says, and the longest one look may be. */
const [SAID, MOST] = [16_384, 1_048_576];

/** How each connection of sccode's own is made. */
export const FOR_OURS: readonly string[] = [
  'ConnectTimeout=10',
  'ServerAliveInterval=15',
  'ServerAliveCountMax=3',
  // What the person's settings have beside a sign-in is for their own: a tunnel can be opened once, a command runs in place of ours.
  'ClearAllForwardings=yes',
  'RemoteCommand=none',
  'PermitLocalCommand=no',
];

export function dial(setup: DialSetup): Dial {
  const { name, config, shared, heard, windows = false, sure = false, patienceMs = LOOK_MS } = setup;
  const mark = `sccode${randomBytes(6).toString('hex')}`;
  let over = false;
  let isIn = false;
  let key: HostKey | undefined;
  let stderr = '';
  let closing: DialWhy | undefined;
  let child: ChildProcess | undefined;
  /** By its own word; the last one said is that of the server itself, not of one on the way there. */
  let saysWindows = false;
  let isThrough = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const answering: Answering = async (prompt) => {
    // However long the person takes.
    clearTimeout(timer);
    try {
      return await setup.answer(prompt, prompt.kind === 'print' ? key : undefined);
    } finally {
      if (isIn && !over) wait();
    }
  };
  const asked = setup.askpass.for(answering);
  const end = (why: DialWhy, said: string): void => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    asked.done();
    heard({ kind: 'ended', why, said });
  };
  /** Undefined where that was tried before, or nothing speaks for it. */
  const turned = (to: boolean): boolean => {
    if (over || sure || to === windows) return false;
    over = true;
    clearTimeout(timer);
    asked.done();
    child?.stdin?.destroy();
    child?.kill();
    heard({ kind: 'turn', windows: to });
    return true;
  };
  const leave = (why: DialWhy): void => {
    closing ??= why;
    clearTimeout(timer);
    child?.stdin?.destroy();
    child?.kill();
  };
  const wait = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!greeted) return leave('silent');
      // Ended for a slow answer, it would end the commands of sessions that go through it, which may be what makes it slow. One that is gone ssh finds by itself.
      timer = setTimeout(() => leave('lost'), STUCK_MS);
      timer.unref();
      heard({ kind: 'late' });
    }, patienceMs);
    timer.unref();
  };

  // ---------- what the shell there says
  let rest = '';
  let lines: string[] = [];
  let greeted = false;
  let unread = false;
  let within = false;
  /** When the look under way was asked for, and what the next is to have. */
  let began: number | undefined;
  let ms = 0;
  let next: Set<Wanted> | undefined;
  const send = (wanted: Iterable<Wanted>): void => {
    began = performance.now();
    wait();
    child?.stdin?.write(windows ? lookOnWindows([...wanted]) : `${[...wanted].join('')}.\n`);
  };
  const line = (text: string): void => {
    if (!text.startsWith(`@${mark} `)) {
      if (within) lines.push(text);
      return;
    }
    switch (text.slice(mark.length + 2)) {
      case 'windows':
        if (!turned(true)) leave('silent');
        return;
      case 'here':
        within = true;
        lines = [];
        return;
      case 'ready': {
        greeted = true;
        within = false;
        clearTimeout(timer);
        const greeting = greetingOf(lines);
        unread = greeting.unread !== undefined;
        heard({ kind: 'ready', ...greeting });
        if (next !== undefined) {
          send(next);
          next = undefined;
        }
        return;
      }
      case 'begin':
        ms = began === undefined ? 0 : performance.now() - began;
        within = true;
        lines = [];
        return;
      case 'end': {
        within = false;
        began = undefined;
        clearTimeout(timer);
        const look = unread ? undefined : readLook(lines);
        if (next !== undefined) {
          send(next);
          next = undefined;
        }
        // A part of it is missing: no program can be begun there now, say.
        heard(unread ? { kind: 'there', ms: Math.round(ms) } : look === undefined ? { kind: 'late' } : { kind: 'look', look, ms: Math.round(ms) });
      }
    }
  };

  // ---------- what ssh says of itself
  let half = '';
  const account = (text: string): void => {
    if (/^debug1: (?:Executing proxy command|Setting implicit ProxyCommand)/.test(text)) isThrough = true;
    const version = /^debug1: Remote protocol version \S+, remote software version (.*)$/.exec(text)?.[1];
    if (version !== undefined) {
      saysWindows = FOR_WINDOWS.test(version);
      // Before its key is looked at or anything asked. Through another host the first to speak is that one.
      if (saysWindows && !isThrough && turned(true)) return;
    }
    const print = /^debug1: Server host key: (\S+) (\S+)/.exec(text);
    if (print !== null) {
      key = { kind: print[1]!.replace(/^(?:sk-)?(?:ssh-|ecdsa-sha2-)|@openssh\.com$/g, '').replace(/^nistp\d+$/, 'ecdsa').toUpperCase(), print: print[2]! };
      heard({ kind: 'reached', key });
    }
    // One that goes there through another host tells of that one first: what it says last holds. Before 8.7 the one line told by what, and the other where.
    const [, by = undefined] = /^(?:Authenticated to .+ using "|debug1: Authentication succeeded \()([\w-]+)/.exec(text) ?? [];
    if (by !== undefined) {
      isIn = true;
      // What it said on the way in is no reason for what comes after.
      stderr = '';
      heard({ kind: 'in', by });
      wait();
    }
    const [there, ip] = /^Authenticated to .+? \((?:\[([^\]]+)\]:\d+|via proxy)\)/.exec(text) ?? [];
    if (there !== undefined) heard({ kind: 'at', ...(ip === undefined ? {} : { ip }) });
  };

  if (shared !== undefined) rmSync(shared, { force: true });
  const options = [
    ...FOR_OURS,
    ...(shared === undefined ? [] : ['ControlMaster=yes', 'ControlPersist=no', `ControlPath=${shared.replaceAll('%', '%%')}`]),
  ];
  const argv = [...(setup.first ?? []), '-F', config, '-v', '-T', '-x', ...options.flatMap((one) => ['-o', one]), '--', name, windows ? WINDOWS_READER : 'sh'];
  try {
    // Apart from any terminal, so an ssh that would ask there asks as it is told to.
    child = spawn(setup.ssh, argv, { env: { ...setup.env, ...asked.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
  } catch (error) {
    queueMicrotask(() => end('ssh', error instanceof Error ? error.message : String(error)));
    return { look: () => undefined, close: () => void (over = true) };
  }
  child.stdin!.on('error', () => undefined);
  child.stdin!.write(windows ? windowsScript(mark) : lookScript(mark));
  child.stdout!.setEncoding('utf8').on('data', (text: string) => {
    if (over) return;
    rest += text;
    if (rest.length > MOST || lines.length > MOST / 16) return leave('other');
    const all = rest.split('\n');
    rest = all.pop()!;
    for (const one of all) if (!over) line(one.replace(/\r$/, ''));
  });
  child.stderr!.setEncoding('utf8').on('data', (text: string) => {
    stderr = (stderr + text).slice(-SAID);
    const all = (half + text).split('\n');
    half = all.pop()!.slice(-SAID);
    for (const one of all) if (!over) account(one.replace(/\r$/, ''));
  });
  child.on('error', (error) => end((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'ssh' : 'other', error.message));
  child.on('close', () => {
    if (shared !== undefined) rmSync(shared, { force: true });
    // Let in, and the shell it was asked for is not there.
    if (isIn && !greeted && closing === undefined && (windows || saysWindows) && turned(!windows)) return;
    const { why, said } = whyEnded(stderr, { isIn: greeted });
    end(closing ?? (why === 'other' && isIn ? 'silent' : why), said);
  });

  return {
    look(wanted = []) {
      if (over) return;
      if (!greeted || began !== undefined) next = new Set([...(next ?? []), ...wanted]);
      else send(wanted);
    },
    close(atOnce = false) {
      if (over) return;
      over = true;
      asked.done();
      if (atOnce || !greeted || shared === undefined) return leave('lost');
      clearTimeout(timer);
      child?.stdin?.destroy();
    },
  };
}
