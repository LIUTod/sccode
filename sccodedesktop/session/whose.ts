/**
 * Whose a change of a file was, when the hands that write files did not record it: from the moment the file was
 * written, and what of the session's ran at that moment. Nothing sees which program writes a file, so this is evidence:
 *
 * - `others`: nothing of the session's that could write ran then.
 * - `ours`: a command ran that names the file, or one so short that another program writing in the same moment is unlikely.
 * - `unclear`: something ran for long and does not name it.
 */

import { lstatSync, statSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import type { CommandEndFact, Line, ResultFact } from '@sccode/home/format';

export type Whose = 'ours' | 'others' | 'unclear';

/** A stretch of time in milliseconds. */
export interface Between {
  readonly from: number;
  readonly to: number;
}

/** One record of the session's: its own or a member's, with the background commands known of. */
export interface Worked {
  readonly lines: readonly Line[];
  readonly jobs?: readonly { readonly id: string; readonly moved?: string; readonly ended?: { readonly at: string } }[];
  /** A member's: its session. */
  readonly session?: string;
}

/** Something that could write, and when it ran. */
export interface Run extends Between {
  /** What it was given: a command, code, arguments. */
  readonly given: string;
  /** What it printed; of one in the background, nothing: a watcher names the files it reads. */
  readonly said: string;
  readonly background?: true;
}

/** The hands that change no file but those they record. */
const NO_OTHERS: ReadonlySet<string> = new Set(['read', 'write', 'edit', 'ask', 'todo', 'remember', 'recall', 'seed']);
/** A command this short, waited for, is taken for the writer of what was written in it. */
const BRIEF_MS = 5_000;
/** How far the time of a file and that of a line may be apart: file systems take theirs from a clock that ticks. */
const SLACK_MS = 20;
/** A time of whole seconds is one a file system rounded, by up to two. */
const ROUNDED_MS = 2_000;
/** What closing a session gives its background commands to end in. */
const CLOSING_MS = 3_000;
/** A command that leaves something running behind it: by `&`, by a process of its own, or as the shell's result says. */
const LEAVES = /(^|[^&>|<])&(\s|$|\))|\bStart-(Process|Job)\b|\bPopen\b/;
const LEFT = 'something it started is still running';

const stringsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(stringsIn) : []);

/** All that could write in these records, up to `now`. */
export function runsIn(records: readonly Worked[], now: number): Run[] {
  const members = new Set(records.flatMap(({ session }) => (session === undefined ? [] : [session])));
  return records.flatMap(({ lines, jobs = [] }) => {
    const runs: Run[] = [];
    const over = lines.length === 0 ? now : Date.parse(lines.at(-1)!.at) + CLOSING_MS;
    const ends = new Map<string, ResultFact | CommandEndFact>(lines.flatMap((line): [string, ResultFact | CommandEndFact][] => (line.kind === 'result' ? [[line.call, line]] : line.kind === 'command-end' ? [[line.id, line]] : [])));
    const gates = new Map(lines.flatMap((line) => (line.kind === 'gate' ? [[line.call, line] as const] : [])));
    for (const line of lines) {
      if (line.kind !== 'command' && (line.kind !== 'call' || NO_OTHERS.has(line.tool))) continue;
      const end = ends.get(line.id);
      const gate = gates.get(line.id);
      // Not run at all; and until the person allowed it, not running.
      if (gate?.allow === false) continue;
      const from = Date.parse(gate?.at ?? line.at);
      const to = end === undefined ? now : Date.parse(end.at);
      const said = end?.text ?? '';
      const args = line.kind === 'call' ? ((line.args ?? {}) as Readonly<Record<string, unknown>>) : { command: line.command };
      const given = line.kind === 'call' ? [line.argsText ?? '', ...stringsIn(line.args)].join('\n') : line.command;
      // What a member did is in its own record.
      if (line.kind === 'call' && line.tool === 'member' && end?.kind === 'result' && end.session !== undefined && members.has(end.session)) continue;
      const job = jobs.find((one) => one.id === line.id);
      // Waited for, and what it left running after it.
      const left = job?.moved === 'left' && args['background'] !== true;
      if (left) runs.push({ from, to, given, said }, { from, to: job.ended === undefined ? now : Date.parse(job.ended.at), given, said: '', background: true });
      else if (job !== undefined || args['background'] === true) runs.push({ from, to: job === undefined ? Math.max(to, Math.min(over, now)) : job.ended === undefined ? now : Date.parse(job.ended.at), given, said: '', background: true });
      else runs.push({ from, to, given, said });
      // What it left running, or what a terminal runs: until when is not known.
      if (!left && ((line.kind === 'call' && /^terminal\.(open|type|press)$/.test(line.tool)) || LEAVES.test(given) || said.includes(LEFT))) runs.push({ from, to: now, given, said: '', background: true });
    }
    return runs;
  });
}

/** Whether a text names one of these files or folders: the name whole, not as a part of another. */
const names = (text: string, all: readonly string[]): boolean => all.some((name) => new RegExp(`(^|[^A-Za-z0-9_.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`).test(text));

/**
 * Whose the last change of a file was. `written`: when it was made, when that is known; `names`: the file's name, and those of
 * the folders made with it; `window`: the turns it was seen in.
 */
export function whose(file: { readonly written?: Between; readonly names: readonly string[]; readonly window: Between }, runs: readonly Run[]): Whose {
  const { from, to } = file.written ?? file.window;
  const then = runs.filter((run) => run.from <= to + SLACK_MS && run.to >= from - SLACK_MS);
  if (then.length === 0) return 'others';
  if (then.some((run) => names(run.given, file.names) || names(run.said, file.names))) return 'ours';
  const brief = (run: Run): boolean => run.background !== true && run.to - run.from <= BRIEF_MS;
  return (file.written === undefined ? then.every(brief) : then.some(brief)) ? 'ours' : 'unclear';
}

/**
 * When the file at `path` was written, if that was within `window`: its contents' own time, or, where that was kept
 * from another place (a file moved, unpacked, copied with its time), the time it came to stand there. Undefined when
 * neither tells: it was touched since, or it is gone. `asItWas`: its contents are the same, and only what it is besides
 * them was changed (that it can be run), which its contents' time does not show.
 */
export function writtenIn(path: string, window: Between, asItWas = false): Between | undefined {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return undefined;
  for (const time of asItWas ? [stat.ctimeMs] : [stat.mtimeMs, stat.ctimeMs]) {
    const last = time % 1000 === 0 ? time + ROUNDED_MS : time;
    if (last >= window.from - SLACK_MS && time <= window.to + SLACK_MS) return { from: time, to: last };
  }
  return undefined;
}

/** The names a command would know a file by: its own, and those of the folders above it, inside `project`, that were made in `window`. */
export function namesOf(path: string, project: string, window: Between): string[] {
  const found = [basename(path)];
  for (let at = dirname(path); at.length > project.length && at.startsWith(project); at = dirname(at)) {
    const made = statSync(at, { throwIfNoEntry: false })?.birthtimeMs;
    if (made === undefined || made + ROUNDED_MS < window.from) break;
    found.push(basename(at));
  }
  return found;
}
