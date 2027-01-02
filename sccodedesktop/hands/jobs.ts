/**
 * Commands running in the background: started so by the model (`background`), or a
 * command that ran past the default time when the model gave no timeout of its own. Each one's output goes whole to a
 * file in the session's `files/jobs/` (at most `KEEP_FILE_BYTES`), readable while it runs. When one ends, whoever
 * listens (the session) is told, with how it ended and the end of what it printed.
 *
 * What a command left running when its shell ended (`npm run dev > log 2>&1 &`) is among them too, until all of it has
 * ended: where its output goes is the command's own affair, so there is none here.
 *
 * A job is named by the call that started it (`c3.1`): unique in the session, and already known to the model.
 *
 * How each stands is kept beside its output (`<id>.json`), so that it can be told after sccode has stopped: jobs end
 * with the program that started them. One found without an end is ended then, if it still runs, and marked so.
 */

import type { ChildProcess } from 'node:child_process';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';

import { renameOver, startedAt } from '@sccode/home/store';
import type { Hand, HandResult } from '@sccode/kernel';

import { firstOf, KEEP_FILE_BYTES, lastOf } from './output.ts';
import { tellingLine } from './telling.ts';

/** How much of the end of a job's output its news and its view carry. */
const TAIL_CHARACTERS = 2_000;
/** How often, at most, a job that prints is told of as it stands (ms). */
const TELL_MS = 250;
/** How far apart the system's word on when a process started and ours may be, for it to be the same process. */
const SAME_PROCESS_MS = 10_000;
/** How long one call waits for a job at most (s). The command it is made from is waited for as long: its clocks stand still meanwhile. */
const MOST_WAIT_S = 600;
/** How long the model's own stop waits for the end (ms). */
const STOP_MS = 5_000;
/** How much of what it has printed so far a wait that ended first tells. */
const SO_FAR_CHARACTERS = 500;

export interface JobView {
  readonly id: string;
  readonly command: string;
  /** When the command itself began. */
  readonly began: string;
  /** When it started in the background: at once, or when it was moved there. */
  readonly started: string;
  /**
   * Moved there while it ran: past the default time, by the person, or because they said something and the turn went on
   * with that (`heard`); `left`: the command has ended, and this is what it left running.
   */
  readonly moved?: 'time' | 'person' | 'heard' | 'left';
  /** Its output file. */
  readonly output: string;
  /** Bytes of output kept so far. */
  readonly bytes: number;
  /** The end of what it printed. */
  readonly tail: string;
  /** Whether its end begins a turn when none is running. */
  readonly wake: boolean;
  /** When it is stopped, if it runs until then: the model gave it a time of its own. */
  readonly until?: string;
  /**
   * `lost`: sccode stopped while it ran, and it ended with it, at a time not seen; `unknown`: on this system it cannot be
   * told whether it still runs.
   */
  readonly ended?: { readonly at: string; readonly code: number | null; readonly signal: string | null; readonly stopped?: string; readonly error?: string; /** It ran on another machine, and the way there ended before it did. */ readonly broke?: string; readonly lost?: 'ended' | 'unknown' };
}

/**
 * Whether its end is waited for, and begins a turn: as the model asked, or as it did before the person's words came
 * first (`heard`), or before the turn had waited for it long enough (`time`) where it has a time of its own, so that it
 * ends. Not of any other that went there by its time, or by the person's hand: that may be a server, which never ends.
 */
export const waitedFor = ({ wake, moved, until, ended }: JobView): boolean => wake && ended === undefined && (moved === undefined || moved === 'heard' || (moved === 'time' && until !== undefined));

/** The model ended it, and knows: nothing is begun to tell it. */
export const endedByModel = ({ ended }: JobView): boolean => ended?.stopped === 'by you';

/** How a command comes to run in the background. */
export interface Moving {
  readonly began?: Date;
  /** When its process began, where that was before it did: one Python runs one code after another. */
  readonly since?: Date;
  readonly moved?: NonNullable<JobView['moved']>;
  /** When it is stopped, having a time of its own. */
  readonly until?: Date;
  /** How it is ended, where that is not by ending its process: code in Python, which goes on after it. */
  readonly stop?: () => void;
  /** What it printed before: written first, so that its file holds all of its output. */
  readonly before?: Promise<{ readonly text: string } | { readonly file: string }>;
}

/** What a running command hands its output to once it is a job. */
export interface JobHook {
  readonly id: string;
  readonly output: string;
  take(text: string): void;
  /** It is stopped later than it was to be: its time stood still for a while. */
  until(at: Date): void;
  /** Its shell has ended, and something it started runs on: how the command ended is told now, and what it left stays, until `end`. */
  leave(code: number | null, signal: NodeJS.Signals | null): void;
  end(code: number | null, signal: NodeJS.Signals | null, error?: string, broke?: string): void;
}

interface Entry {
  view: JobView;
  /** None for one from before sccode last started. */
  readonly child?: ChildProcess;
  readonly stop?: (() => void) | undefined;
  readonly since?: string | undefined;
  readonly stream?: WriteStream;
  /** Output held back until what came before it is written. */
  held?: string[];
  tail: string;
  cut: boolean;
  stopping?: string;
  telling?: ReturnType<typeof setTimeout>;
}

/** What `<id>.json` holds: the view without its tail (the file has it), the process, since when that is there if longer than the command, and why it is being stopped. */
type Kept = Omit<JobView, 'tail' | 'output'> & { readonly pid?: number; readonly since?: string; readonly stopping?: string };

/** What it is known by, in a line. */
export const commandLineOf = (command: string): string => {
  const line = tellingLine(command);
  return line.length > 120 ? `${firstOf(line, 119)}…` : line;
};
const seconds = (from: string, to: string): string => String(Math.round((Date.parse(to) - Date.parse(from)) / 1000));

export class Jobs {
  readonly #folder: string;
  readonly #kill: (child: ChildProcess, signal: NodeJS.Signals) => void;
  readonly #all = new Map<string, Entry>();
  readonly #listeners = new Set<(job: JobView, news: string) => void>();
  readonly #changes = new Set<() => void>();
  readonly #watchers = new Set<(job: JobView) => void>();
  /** Those who wait for a job in a call (`waitFor`). */
  readonly #waits = new Set<() => void>();

  /** `files`: the session's `files/`; `kill`: ends a child and everything it started. */
  constructor(files: string, kill: (child: ChildProcess, signal: NodeJS.Signals) => void) {
    this.#folder = join(files, 'jobs');
    this.#kill = kill;
    this.#earlier();
  }

  /** The jobs from before sccode last started, as they were left: none of them runs now. */
  #earlier(): void {
    if (!existsSync(this.#folder)) return;
    for (const name of readdirSync(this.#folder).filter((one) => one.endsWith('.json'))) {
      let kept: Kept;
      try {
        kept = JSON.parse(readFileSync(join(this.#folder, name), 'utf8')) as Kept;
      } catch {
        continue;
      }
      const { pid, since, stopping, ...view } = kept;
      const output = join(this.#folder, `${view.id}.txt`);
      const tail = tailOf(output);
      const entry: Entry = { view: { ...view, output, bytes: existsSync(output) ? statSync(output).size : view.bytes, tail }, tail, cut: false };
      this.#all.set(view.id, entry);
      if (view.ended !== undefined) continue;
      entry.view = { ...entry.view, ended: { at: new Date().toISOString(), code: null, signal: null, ...(stopping === undefined ? {} : { stopped: stopping }), lost: endOrphan(pid, since ?? view.began) } };
      this.#keep(entry);
    }
    // By number, as they were started: a folder lists them by letter.
    const order = [...this.#all.entries()].sort(([, a], [, b]) => a.view.started.localeCompare(b.view.started));
    this.#all.clear();
    for (const [id, entry] of order) this.#all.set(id, entry);
  }

  /** How a job stands, written beside its output; whole or not at all. */
  #keep(entry: Entry): void {
    const { tail: _tail, output: _output, ...view } = entry.view;
    const kept: Kept = { ...view, ...(entry.child?.pid === undefined ? {} : { pid: entry.child.pid }), ...(entry.since === undefined ? {} : { since: entry.since }), ...(entry.stopping === undefined ? {} : { stopping: entry.stopping }) };
    const path = join(this.#folder, `${view.id}.json`);
    try {
      writeFileSync(`${path}.partial`, JSON.stringify(kept));
      renameOver(`${path}.partial`, path);
    } catch {
      // A disk that takes nothing more: the job goes on, and is only not known of after a restart.
    }
  }

  #tell(entry: Entry): void {
    if (entry.telling !== undefined) clearTimeout(entry.telling);
    delete entry.telling;
    for (const watcher of this.#watchers) watcher(entry.view);
  }

  /** Takes a running child as job `id`: its output goes to the job's file, whole, and its end is told. */
  adopt(id: string, command: string, child: ChildProcess, wake: boolean, moving: Moving = {}): JobHook {
    mkdirSync(this.#folder, { recursive: true });
    const output = join(this.#folder, `${id}.txt`);
    const stream = createWriteStream(output);
    stream.on('error', () => {});
    const started = new Date();
    const entry: Entry = {
      view: { id, command, began: (moving.began ?? started).toISOString(), started: started.toISOString(), ...(moving.moved === undefined ? {} : { moved: moving.moved }), output, bytes: 0, tail: '', wake, ...(moving.until === undefined ? {} : { until: moving.until.toISOString() }) },
      child,
      stop: moving.stop,
      since: moving.since?.toISOString(),
      stream,
      tail: '',
      cut: false,
    };
    this.#all.set(id, entry);
    this.#keep(entry);
    for (const listener of this.#changes) listener();
    this.#tell(entry);
    const write = (text: string): void => void (entry.held === undefined ? stream.write(text) : entry.held.push(text));
    let whole = Promise.resolve();
    if (moving.before !== undefined) {
      entry.held = [];
      whole = moving.before
        .then(async (before) => {
          const file = 'file' in before;
          const last = file ? tailOf(before.file) : before.text;
          entry.tail = lastOf(last + entry.tail, TAIL_CHARACTERS);
          entry.view = { ...entry.view, bytes: entry.view.bytes + (file ? statSync(before.file).size : Buffer.byteLength(before.text)), tail: entry.tail };
          if (file) await new Promise<void>((done) => createReadStream(before.file).on('error', () => done()).on('end', () => done()).pipe(stream, { end: false }));
          else stream.write(before.text);
        })
        .catch(() => undefined)
        .then(() => {
          for (const text of entry.held ?? []) stream.write(text);
          delete entry.held;
          this.#tell(entry);
        });
    }
    return {
      id,
      output,
      take: (text) => {
        if (text === '' || entry.view.ended !== undefined) return;
        entry.tail = lastOf(entry.tail + text, TAIL_CHARACTERS);
        entry.view = { ...entry.view, tail: entry.tail };
        entry.telling ??= setTimeout(() => this.#tell(entry), TELL_MS);
        if (entry.cut) return;
        const bytes = Buffer.byteLength(text);
        if (entry.view.bytes + bytes > KEEP_FILE_BYTES) {
          entry.cut = true;
          write(`\n[… what it printed past ${String(KEEP_FILE_BYTES / 1024 / 1024)} MiB was not kept …]\n`);
          return;
        }
        entry.view = { ...entry.view, bytes: entry.view.bytes + bytes };
        write(text);
      },
      until: (at) => {
        if (entry.view.ended !== undefined || entry.view.until === undefined) return;
        entry.view = { ...entry.view, until: at.toISOString() };
        this.#keep(entry);
        this.#tell(entry);
      },
      leave: (code, signal) => {
        // Being stopped, it is told of once all of it has ended.
        if (entry.view.ended !== undefined || entry.stopping !== undefined) return;
        const over = { ...entry, view: { ...entry.view, ended: { at: new Date().toISOString(), code, signal } } };
        // The time was the command's: what it left has none.
        const { until: _until, ...view } = entry.view;
        entry.view = { ...view, moved: 'left', wake: false };
        this.#keep(entry);
        for (const listener of this.#listeners) listener(over.view, `${newsOf(over)}\nSomething it started is still running: jobs.list shows it, jobs.stop ends it.`);
        this.#tell(entry);
      },
      end: (code, signal, error, broke) => {
        if (entry.view.ended !== undefined) return;
        void whole.then(() => stream.end());
        entry.view = {
          ...entry.view,
          ended: { at: new Date().toISOString(), code, signal, ...(entry.stopping === undefined ? {} : { stopped: entry.stopping }), ...(error === undefined ? {} : { error }), ...(broke === undefined ? {} : { broke }) },
        };
        this.#keep(entry);
        const news = newsOf(entry);
        for (const listener of this.#listeners) listener(entry.view, news);
        for (const listener of this.#changes) listener();
        this.#tell(entry);
      },
    };
  }

  /** Every job of this session, running or ended, oldest first. */
  list(): readonly JobView[] {
    return [...this.#all.values()].map((entry) => entry.view);
  }

  /** The news of a job that ended, as the model is told it; undefined while it runs, or for none of this name. */
  news(id: string): string | undefined {
    const entry = this.#all.get(id);
    return entry?.view.ended === undefined ? undefined : newsOf(entry);
  }

  /** Ends a running job and everything it started; `why` goes into its news. */
  stop(id: string, why: string): 'stopping' | 'ended' | 'none' {
    const entry = this.#all.get(id);
    if (entry === undefined) return 'none';
    if (entry.view.ended !== undefined || entry.child === undefined) return 'ended';
    const { child } = entry;
    if (entry.stopping === undefined) {
      entry.stopping = why;
      // Before it is seen to end: when sccode itself is ending, there may be no one left to see it.
      this.#keep(entry);
    }
    if (entry.stop !== undefined) {
      entry.stop();
      return 'stopping';
    }
    this.#kill(child, 'SIGTERM');
    setTimeout(() => {
      if (entry.view.ended !== undefined) return;
      this.#kill(child, 'SIGKILL');
      // Something that left its group may hold its output open for ever: no longer listened to, the job has ended.
      setTimeout(() => {
        if (entry.view.ended === undefined) for (const stream of [child.stdout, child.stderr]) stream?.destroy();
      }, 500).unref();
    }, 2000).unref();
    return 'stopping';
  }

  /** Ends a job and waits until it has ended, for `ms` at most: whether it has. */
  async end(id: string, why: string, ms = 5_000): Promise<boolean> {
    const over = (): boolean => this.#all.get(id)?.view.ended !== undefined;
    if (this.stop(id, why) !== 'stopping' || over()) return true;
    return new Promise((done) => {
      const finish = (ended: boolean): void => {
        clearTimeout(timer);
        forget();
        done(ended);
      };
      const timer = setTimeout(() => finish(false), ms);
      const forget = this.onChange(() => over() && finish(true));
    });
  }

  /**
   * Waits for the end of a job, for `ms` at most: of one that has ended and left something running, for the end of that.
   * `heeded`: the person said something first (`heed`), which the model is to hear.
   */
  async waitFor(id: string, ms: number, signal: AbortSignal): Promise<'ended' | 'late' | 'heeded' | 'stopped'> {
    const now = (): JobView | undefined => this.#all.get(id)?.view;
    const left = now()?.moved === 'left';
    const over = (): boolean => now()?.ended !== undefined || (!left && now()?.moved === 'left');
    if (over()) return 'ended';
    if (signal.aborted) return 'stopped';
    return new Promise((done) => {
      const finish = (came: 'ended' | 'late' | 'heeded' | 'stopped'): void => {
        clearTimeout(timer);
        forget();
        this.#waits.delete(heeded);
        signal.removeEventListener('abort', stopped);
        done(came);
      };
      const timer = setTimeout(() => finish('late'), ms);
      const forget = this.onJob((job) => job.id === id && over() && finish('ended'));
      const heeded = (): void => finish('heeded');
      const stopped = (): void => finish('stopped');
      this.#waits.add(heeded);
      signal.addEventListener('abort', stopped, { once: true });
    });
  }

  /** The person has said something: no call waits for a job any longer. */
  heed(): void {
    for (const wait of [...this.#waits]) wait();
  }

  /** Ends every running job. */
  stopAll(why: string): void {
    for (const entry of this.#all.values()) if (entry.view.ended === undefined) this.stop(entry.view.id, why);
  }

  /** Called when a job ends, with the news to give the model. Returns: stop listening. */
  onEnd(listener: (job: JobView, news: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Called when a job starts or ends. Returns: stop listening. */
  onChange(listener: () => void): () => void {
    this.#changes.add(listener);
    return () => this.#changes.delete(listener);
  }

  /** Called with a job as it stands when it starts, prints (at most a few times a second), or ends. Returns: stop listening. */
  onJob(watcher: (job: JobView) => void): () => void {
    this.#watchers.add(watcher);
    return () => this.#watchers.delete(watcher);
  }

  /** How many are running now. */
  running(): number {
    return [...this.#all.values()].filter((entry) => entry.view.ended === undefined).length;
  }
}

/** The end of a file, from where a line begins when it can be told. */
function tailOf(path: string): string {
  if (!existsSync(path)) return '';
  const size = statSync(path).size;
  // At most three bytes a character of what is mostly text; the rest of a cut character is dropped below.
  const from = Math.max(0, size - TAIL_CHARACTERS * 3);
  const bytes = Buffer.alloc(size - from);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, bytes, 0, bytes.length, from);
  } finally {
    closeSync(fd);
  }
  return lastOf(bytes.toString('utf8').replace(/^\ufffd+/, ''), TAIL_CHARACTERS);
}

/** Ends what a stopped sccode left running under this number, when it is that process and not another given the number since. */
function endOrphan(pid: number | undefined, began: string): 'ended' | 'unknown' {
  if (process.platform === 'win32') return 'unknown';
  if (pid === undefined) return 'ended';
  const started = startedAt(pid);
  if (started === undefined || Math.abs(started - Date.parse(began)) > SAME_PROCESS_MS) return 'ended';
  try {
    process.kill(-pid, 'SIGTERM');
    setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // Gone by then.
      }
    }, 2000).unref();
  } catch {
    // Gone meanwhile.
  }
  return 'ended';
}

/** How a job ended, in words; one lost with sccode ended at a time no one saw, so none is given. */
export function endOf(view: JobView): string {
  const ended = view.ended!;
  const after = ` after ${seconds(view.began, ended.at)} s`;
  if (ended.lost === 'unknown') return 'was running when sccode stopped; whether it still runs is not known';
  if (ended.lost === 'ended') return ended.stopped === undefined ? 'ended when sccode stopped' : `was stopped (${ended.stopped})`;
  if (ended.error !== undefined) return `could not run (${ended.error})${after}`;
  if (ended.stopped !== undefined) return `was stopped (${ended.stopped})${after}`;
  if (ended.broke !== undefined) return `ended${after}: ${ended.broke}`;
  if (view.moved === 'left') return `ended${after}`;
  return ended.signal === null ? `ended with exit code ${String(ended.code)}${after}` : `was ended by ${ended.signal}${after}`;
}

function newsOf(entry: Entry): string {
  const { view } = entry;
  if (view.moved === 'left') return `Background job ${view.id} (left running by a command that had exited) ${endOf(view)}: ${commandLineOf(view.command)}\nWhat it printed was not collected.`;
  const kept = `Its output (${String(view.bytes)} bytes${entry.cut ? `, cut at ${String(KEEP_FILE_BYTES / 1024 / 1024)} MiB` : ''}) is in ${view.output}.`;
  // What it printed before the model ended it is in its file, where that is wanted.
  if (endedByModel(view)) return `Background job ${view.id} ${endOf(view)}: ${commandLineOf(view.command)}\n${kept}`;
  const tail = entry.tail.trimEnd();
  return `Background job ${view.id} ${endOf(view)}: ${commandLineOf(view.command)}\n${kept}${tail === '' ? ' It printed nothing.' : `\nIt ended with:\n${tail}`}`;
}

const idOf = (raw: unknown): string | undefined => {
  const { id } = raw as { id?: unknown };
  return typeof id === 'string' && id !== '' ? id : undefined;
};

/**
 * The jobs in the library: `jobs.list`, `jobs.wait` and `jobs.stop`. `spoken`: whether the person has said something the
 * model has not heard. `hold`: the clocks of the command a wait is made from stand still until what it returns is called.
 */
export function jobHands(jobs: Jobs, spoken: () => boolean = () => false, hold: () => () => void = () => () => undefined): Hand[] {
  const none = (id: string): HandResult => ({ ok: false, text: `There is no job ${id} in this session.` });
  const list: Hand = {
    name: 'jobs.list',
    description: 'The commands and Python of this session running in the background, and those that ended: each with its id, how it stands, the command and where its output is.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    concurrent: true,
    async run(): Promise<HandResult> {
      const all = jobs.list();
      if (all.length === 0) return { ok: true, text: 'No background jobs in this session.' };
      const now = new Date().toISOString();
      return {
        ok: true,
        text: all
          .map((job) => {
            const state = job.ended === undefined ? `running for ${seconds(job.began, now)} s` : endOf(job).replace(/^was /, '');
            const left = job.moved === 'left' ? ' · left running by a command that had exited: what it prints is not collected' : '';
            return `${job.id} · ${state} · ${commandLineOf(job.command)}${left}${left !== '' && job.bytes === 0 ? '' : ` · output: ${job.output} (${String(job.bytes)} bytes)`}`;
          })
          .join('\n'),
      };
    },
  };
  const stop: Hand = {
    name: 'jobs.stop',
    description: 'End a background command of this session, and everything it started, by its id.',
    parameters: { type: 'object', properties: { id: { type: 'string', description: 'The job id, as jobs.list shows it.' } }, required: ['id'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const id = idOf(raw);
      if (id === undefined) return { ok: false, text: 'Give the job id.' };
      // Ending what this session itself started: nothing to ask.
      await ctx.gate({ allow: true, by: 'rule', rule: 'own-job' });
      const done = jobs.stop(id, 'by you');
      if (done === 'none') return none(id);
      if (done === 'ended') return { ok: true, text: `Job ${id} had already ended.` };
      return { ok: true, text: (await jobs.waitFor(id, STOP_MS, ctx.signal)) === 'ended' ? `Job ${id} is stopped.` : `Job ${id} is being stopped, and has not ended yet; you are told when it has.` };
    },
  };
  const wait: Hand = {
    name: 'jobs.wait',
    description: `Wait for the end of a background command of this session, here in the turn; comes back as it ends. The time running out is no failure: it says so, with what was printed last. What the person says ends the wait.`,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The job id, as jobs.list shows it.' },
        timeout: { type: 'number', description: `Seconds at most, ${String(MOST_WAIT_S)} by default and the most.` },
      },
      required: ['id'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const id = idOf(raw);
      if (id === undefined) return { ok: false, text: 'Give the job id.' };
      const { timeout } = raw as { timeout?: unknown };
      const most = typeof timeout === 'number' && Number.isFinite(timeout) ? timeout : MOST_WAIT_S;
      // More than there can be is mostly milliseconds.
      if (most > MOST_WAIT_S) return { ok: false, text: `Not waited: timeout is in seconds, ${String(MOST_WAIT_S)} at most.` };
      const now = (): JobView | undefined => jobs.list().find((job) => job.id === id);
      const before = now();
      if (before === undefined) return none(id);
      if (before.ended !== undefined) return { ok: true, text: `Job ${id} had already ended: ${endOf(before).replace(/^was /, '')}.` };
      const goOn = hold();
      const came = await (spoken() ? Promise.resolve('heeded' as const) : jobs.waitFor(id, Math.max(0.1, most) * 1000, ctx.signal)).finally(goOn);
      const job = now()!;
      if (came === 'ended') return { ok: true, text: `Job ${id} ${job.ended === undefined ? 'has ended' : endOf(job)}, as told next.` };
      if (came === 'stopped') return { ok: false, text: 'Stopped waiting.' };
      const running = `Job ${id} is still running after ${seconds(job.began, new Date().toISOString())} s`;
      if (came === 'heeded') return { ok: true, text: `${running}: something was said to you, as told next.` };
      const printed = lastOf(job.tail, SO_FAR_CHARACTERS).trim();
      return { ok: true, text: `${running}. ${printed === '' ? 'It has printed nothing so far.' : `The last it printed:\n${printed}`}` };
    },
  };
  return [list, wait, stop];
}
