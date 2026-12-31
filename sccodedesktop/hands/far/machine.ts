/**
 * One server as the hands use it: its files, its commands, the account they run as. The sessions of all projects on it
 * share it. The channel for files is opened when something is asked of it and shut once nothing was for a while; the
 * account is read when the first command needs it, and again as this computer's own environment is (`environment.ts`).
 */

import { spawn } from 'node:child_process';

import { NOT_FOUND } from '../environment.ts';
import { guarded } from '../guard.ts';
import { portsOf, type Ports } from './ports.ts';
import { farAccount, given, startFar, type FarAccount, type FarProcess, type Reach, type Reached } from './run.ts';
import { FarError, openSftp, type Sftp } from './sftp.ts';
import { agentsThere } from './terminal.ts';
import { lastOf } from './why.ts';

export interface Came {
  /** Undefined: the connection broke. */
  readonly code: number | undefined;
  readonly out: Buffer;
  readonly err: string;
}

export interface FarMachine {
  readonly name: string;
  /** What `work` does with its files. A channel that turns out to have ended since it was last used is opened again, once, for what only looks. */
  files<T>(work: (files: Sftp) => Promise<T>, looks?: true): Promise<T>;
  account(): Promise<FarAccount>;
  start(command: string, folder: string, env?: Readonly<Record<string, string>>): Promise<FarProcess>;
  /** How ssh is started for a terminal of the agent's in a folder there; `shell`: the one that runs in it. */
  terminal(folder: string): Promise<Reached & { readonly shell: string }>;
  /** A command of sccode's own, written for `sh`. */
  begin(command: string, folder: string, more?: { readonly env?: Readonly<Record<string, string>>; readonly input?: string | Buffer }): Promise<FarProcess>;
  /** One that is short, and its output whole. */
  ask(command: string, folder: string, more?: { readonly env?: Readonly<Record<string, string>>; readonly ms?: number; readonly input?: string | Buffer }): Promise<Came>;
  /** Its ports, as it has them itself: `localhost` is that server. */
  readonly ports: Ports;
  /** Another machine may answer from now on (its address was changed, it was taken away): what was read of this one is forgotten, its channel shut. */
  anew(): void;
  close(): void;
}

const IDLE_MS = 5 * 60_000;
const FRESH_MS = 5 * 60_000;
const ASK_MS = 20_000;
/** What a command of sccode's own prints at most: past it, it is not one of those. */
const MOST = 64 * 1024 * 1024;

export function farMachine(name: string, reach: Reach, idle = IDLE_MS): FarMachine {
  let channel: Promise<Sftp> | undefined;
  let used = 0;
  /** What is done with files now: a large one takes longer over a slow line than a channel rests. */
  let busy = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let account: { readonly its: Promise<FarAccount>; readonly at: number; missed: boolean } | undefined;
  let closed = false;
  /** Temporary files a write of this machine's left there: their whole paths. The next channel for files takes them away first. */
  const left = new Set<string>();

  const open = async (): Promise<Sftp> => {
    const reached = await reach(['-s'], ['sftp']);
    const [program, ...args] = reached.argv;
    const child = spawn(program!, args, { env: { ...reached.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
    guarded(child);
    let said = '';
    child.stderr.on('data', (chunk: Buffer) => (said = (said + chunk.toString('utf8')).slice(-4_000)));
    const ended = new Promise<string>((done) => {
      const over = (why?: string): void => {
        reached.done();
        done(why ?? (lastOf(said) || 'the connection ended'));
      };
      child.once('error', (error) => over(error.message));
      child.once('close', () => over());
    });
    const sftp = await openSftp({ input: child.stdin, output: child.stdout, ended, end: () => void child.kill() });
    // One that is answered is done with: it is away, or it may not be taken away, now or later.
    await Promise.all([...left].map((path) => sftp.remove(path).then(() => left.delete(path), (error: unknown) => isGone(error) || left.delete(path))));
    return sftp;
  };
  const drop = (): void => {
    clearTimeout(resting);
    const its = channel;
    channel = undefined;
    void its?.then((sftp) => sftp.close(), () => undefined);
  };
  const rests = (): void => {
    clearTimeout(resting);
    resting = setTimeout(() => (busy === 0 && Date.now() - used >= idle ? drop() : rests()), idle);
    resting.unref();
  };
  const isGone = (error: unknown): boolean => error instanceof FarError && error.why === 'gone';

  const machine: FarMachine = {
    name,
    ports: portsOf(reach, (command, folder) => machine.ask(command, folder)),
    async files(work, looks) {
      for (let again = false; ; again = true) {
        if (closed) throw new FarError('gone', 'sccode is ending');
        const stood = channel !== undefined;
        const mine = (channel ??= open());
        used = Date.now();
        busy += 1;
        rests();
        try {
          return await work(await mine);
        } catch (error) {
          if (error instanceof FarError && error.left !== undefined) left.add(error.left);
          if (!isGone(error)) throw error;
          if (channel === mine) drop();
          if (again || !stood || looks !== true) throw error;
        } finally {
          busy -= 1;
          used = Date.now();
        }
      }
    },
    account() {
      if (account === undefined || account.missed || Date.now() - account.at > FRESH_MS) {
        const mine = { its: reach([], []).then(farAccount), at: Date.now(), missed: false };
        account = mine;
        mine.its.catch(() => void (account === mine && (account = undefined)));
      }
      return account.its;
    },
    async start(command, folder, env = {}) {
      const { shell, env: its } = await machine.account();
      const far = startFar(await reach([], []), { command, folder, shell, env: { ...its, ...env } });
      guarded(far.child);
      far.child.once('exit', (code) => void (code === NOT_FOUND && account !== undefined && (account.missed = true)));
      return far;
    },
    async terminal(folder) {
      const { bash, env } = await machine.account();
      return { ...(await reach(['-tt'], [agentsThere({ folder, bash, env })])), shell: bash ? 'bash' : 'sh' };
    },
    async begin(command, folder, { env = {}, input } = {}) {
      const { shell, env: its } = await machine.account();
      const whole = input === undefined ? command : `${given(input)}${command}`;
      const far = startFar(await reach([], []), { command: whole, folder, shell: /\/(?:bash|dash|ash|sh)$/.test(shell) ? shell : '/bin/sh', env: { ...its, ...env }, own: true });
      guarded(far.child);
      return far;
    },
    async ask(command, folder, { ms = ASK_MS, ...more } = {}) {
      const far = await machine.begin(command, folder, more);
      return new Promise((done, fail) => {
        const out: Buffer[] = [];
        let size = 0;
        let err = '';
        const timer = setTimeout(() => far.child.kill('SIGKILL'), ms);
        timer.unref();
        far.child.stdout!.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MOST) far.child.kill('SIGKILL');
          else out.push(chunk);
        });
        far.child.stderr!.on('data', (chunk: Buffer) => (err = (err + chunk.toString('utf8')).slice(-20_000)));
        far.child.once('error', (error) => (clearTimeout(timer), fail(error)));
        far.child.once('close', (code) => {
          clearTimeout(timer);
          const broke = far.broke();
          if (broke === 'before') return fail(new FarError('gone', lastOf(err) || 'the connection ended'));
          done({ code: broke === undefined ? (code ?? undefined) : undefined, out: Buffer.concat(out), err });
        });
      });
    },
    anew() {
      account = undefined;
      drop();
    },
    close() {
      closed = true;
      drop();
    },
  };
  return machine;
}
