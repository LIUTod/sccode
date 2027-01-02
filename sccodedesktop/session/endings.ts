/**
 * How what a step left at work in the background ended: a command, code in Python, a member. The step's own result says
 * only that it goes on; its end is in the record as what the program told the model of it (`hands/jobs.ts`, `crew.ts`),
 * and is read from those words here. What they do not say is left out, and an end told in words not known here is passed
 * over. Pure.
 */

import type { Line } from '@sccode/home/format';

type CallLine = Extract<Line, { kind: 'call' }>;

export type How =
  | { readonly end: 'done' }
  /** `text`: what the step's result would be, had the turn waited: the last of what was printed, and how it ended; `within`: it begins in the middle of more. */
  | { readonly end: 'failed'; readonly text: string; readonly within: boolean }
  | { readonly end: 'stopped'; readonly by?: 'person' | 'agent' | 'readOnly' }
  /** With sccode, which was closed (`app`) or stopped (`lost`); or it is not known whether. */
  | { readonly end: 'cut'; readonly by: 'app' | 'lost' | 'unknown' };

export interface Ending {
  /** What began it: a step, or a call made by a script in one. */
  readonly call: CallLine;
  /** When it ended, where that is known. */
  readonly at?: string;
  readonly how: How;
}

/** How a command ended, and how many seconds after it began; the line it is known by follows. The end of what it left running is told in another form: it is not the command's. */
export const JOB =
  /^Background job (\S+) (?:ended with exit code (?<code>\d+)|was ended by (?<signal>\w+)|could not run \((?<error>[^\n]*?)\)(?= after \d)|was stopped \((?<why>[^()\n]*)\)|(?<lost>ended when sccode stopped)|(?<unknown>was running when sccode stopped; whether it still runs is not known))(?: after (?<seconds>\d+) s)?: /;
/** How much it printed in all, and the last of it. */
export const PRINTED = /\nIts output \((\d+) bytes[^\n]*\nIt ended with:\n([\s\S]*?)(?:\nSomething it started is still running: [^\n]*)?$/;
/** So many characters of the last of it are told, the blank ones at its end left out. */
const TOLD = 2000;
export const LATE = 'it ran past its time';
const STOPPED: Readonly<Record<string, How>> = {
  'by the person': { end: 'stopped', by: 'person' },
  'by you': { end: 'stopped', by: 'agent' },
  'the person set read-only': { end: 'stopped', by: 'readOnly' },
  'the session ended': { end: 'cut', by: 'app' },
};

/** What a call that gave a member work comes back with while the member is at it. */
const GIVEN = /^Member (.+?) (is working on it|goes on with it|is told: it sees it before its next question); you are told when it ends\./;
const REPORT = /^Member ([^:\n]+): (done|cut|stopped|failed|budget|lost)(?: \(|, \d)/;
/** It was to go on when a command of its own had ended, and does not: the person ended that (the reason follows), or its lead's turn. */
const NOT_ON = /^Member ([^:\n]+) did not go on: (?:\S+ was stopped \(([^()\n]*)\))?/;
const goesOn = (report: string): boolean => report.split('\n\n')[0]!.endsWith(' It goes on when that ends, and you are told.');
/** How long its turn took, in seconds; less than one is not told. */
function tookIn(report: string): number {
  const [, hours = 0, minutes = 0, seconds = 0] = /, [\d,]+ steps?\. It took (?:(\d+) h ?)?(?:(\d+) min ?)?(?:(\d+) s)?\./.exec(report.split('\n\n')[0]!) ?? [];
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/** So many seconds after `from`; where that is not known or cannot be, when it was told. Over before `since`, it would have been told sooner. */
function endedAt(told: string, from: string | undefined, seconds: number, since = 0): string {
  const then = Date.parse(from ?? '') + seconds * 1000;
  return then >= since && then < Date.parse(told) ? new Date(then).toISOString() : told;
}

/** When a command ended that ran for so many seconds. It ran still as its call came back (`back`): over before that, they were counted from there, as they were before 1.0.6. */
const jobEndedAt = (told: string, began: string | undefined, back: string, seconds: number): string => endedAt(told, Date.parse(began ?? '') + seconds * 1000 >= Date.parse(back) ? began : back, seconds);

/** How a command ended, by what `JOB` found in `told`. Code in Python has no exit code of its own: the last of what it printed says how it ended. */
function jobEnd({ tool, args }: CallLine, told: string, { code, signal, error, why, lost, unknown }: Readonly<Record<string, string | undefined>>): How {
  if (lost !== undefined) return { end: 'cut', by: 'lost' };
  if (unknown !== undefined) return { end: 'cut', by: 'unknown' };
  if (why !== undefined && why !== LATE) return STOPPED[why] ?? { end: 'stopped' };
  if (code === '0') return { end: 'done' };
  const { timeout } = (args ?? {}) as { readonly timeout?: unknown };
  let note = '';
  if (error !== undefined) note = `(could not run: ${error})`;
  else if (tool === 'python') note = '';
  else if (why !== undefined) note = typeof timeout === 'number' ? `(stopped after ${String(Math.max(timeout, 1))} s: ${LATE})` : `(stopped: ${LATE})`;
  else note = signal === undefined ? `(exit code ${code!})` : `(ended by ${signal})`;
  const [, bytes = '0', last = ''] = PRINTED.exec(told) ?? [];
  return { end: 'failed', text: [last, note].filter((one) => one !== '').join('\n'), within: last.length + Number(bytes) - Buffer.byteLength(last) >= TOLD };
}

/** What a member is at: the call that gave it that, and when, where its turn began with it; `over`: it was told how that ended. */
interface AtWork {
  readonly call: CallLine;
  readonly from?: string | undefined;
  readonly over?: true;
}

/** Each by the step it was begun in, in the order they were told. */
export function endingsIn(lines: readonly Line[]): ReadonlyMap<string, readonly Ending[]> {
  const found = new Map<string, Ending[]>();
  const calls = new Map<string, CallLine>();
  /** The step a call is: for one made by a script, that the script was. */
  const steps = new Map<string, string>();
  const began = new Map<string, string>();
  const back = new Map<string, string>();
  const members = new Map<string, AtWork>();
  /** When an end was last told or would have been: with a question, or by a turn begun for it. A member may have waited for its place among those at work, which is not in the time it took. */
  let tellable = 0;
  const add = (ending: Ending): void => {
    const step = steps.get(ending.call.id)!;
    found.set(step, [...(found.get(step) ?? []), ending]);
  };

  /** What a member was given, or how it ended, as the result of a call. */
  const given = (call: CallLine, text: string): void => {
    const [, name, how] = GIVEN.exec(text) ?? [];
    if (name !== undefined) {
      const [joins, now] = [how!.startsWith('is told'), members.get(name)];
      // Words for one at work are part of what it is at.
      if (!joins || now === undefined || now.over === true) members.set(name, { call, from: joins ? undefined : began.get(call.id) });
      return;
    }
    const reported = REPORT.exec(text)?.[1];
    if (reported !== undefined && goesOn(text)) members.set(reported, { call });
    else if (reported !== undefined) members.delete(reported);
  };
  const told = (text: string, at: string): void => {
    const job = JOB.exec(text);
    if (job !== null) {
      const [call, from, { seconds }] = [calls.get(job[1]!), back.get(job[1]!), job.groups!];
      if (call !== undefined && from !== undefined) add({ call, ...(seconds === undefined ? {} : { at: jobEndedAt(at, began.get(call.id), from, Number(seconds)) }), how: jobEnd(call, text, job.groups!) });
      return;
    }
    const off = NOT_ON.exec(text);
    const [, name, end] = off ?? REPORT.exec(text) ?? [];
    const its = name === undefined ? undefined : members.get(name);
    if (its === undefined) return;
    const { call, from } = its;
    if (end === 'done' && goesOn(text)) return void members.set(name!, { call });
    if (off !== null) add({ call, how: STOPPED[end ?? ''] ?? { end: 'stopped', by: 'person' } });
    else if (end === 'lost') add({ call, how: { end: 'cut', by: 'lost' } });
    else add({ call, at: endedAt(at, from, tookIn(text), tellable), how: end === 'done' || end === 'stopped' ? { end } : { end: 'failed', text, within: false } });
    // Done, what it does after that is something else; else it may be gone on with.
    if (end === 'done') members.delete(name!);
    else members.set(name!, { call, over: true });
  };

  for (const line of lines) {
    if (line.kind === 'call') {
      calls.set(line.id, line);
      steps.set(line.id, line.parent === undefined ? line.id : (steps.get(line.parent) ?? line.parent));
    } else if (line.kind === 'gate') began.set(line.call, line.at);
    else if (line.kind === 'result') {
      if (line.ok) back.set(line.call, line.at);
      const call = calls.get(line.call);
      if (call?.tool === 'member') given(call, line.text ?? '');
    } else if (line.kind === 'model') tellable = Date.parse(line.at) - (line.ms ?? 0);
    else if (line.kind === 'turn-start' && line.by === 'app') tellable = Date.parse(line.at);
    else if (line.kind === 'said' && line.who === 'app' && line.text !== undefined) told(line.text, line.at);
  }
  return found;
}
