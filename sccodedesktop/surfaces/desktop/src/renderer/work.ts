/**
 * What the window hears of the work under way that no fact holds: what running commands print, whether the model
 * service is being asked again, when it was last heard from, and the background commands. And what the person does to
 * them (`session/requests/work.ts`).
 */

import type { Notice, Response } from '@sccode/session/protocol';
import type { TurnView } from '@sccode/session/transcript';

import { failure } from './client.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, getState, onConnected, onNotice, onRead } from './store.ts';

export type Job = Extract<Response, { jobs: unknown }>['jobs'][number];
export type FailureKind = NonNullable<TurnView['failure']>;
export type OutputPiece = Extract<Response, { output: unknown }>['output'];

/** The model service did not answer and is asked again. */
export interface Retrying {
  readonly attempt: number;
  readonly of?: number | undefined;
  /** It has not been reached since then, and is waited for. */
  readonly since?: string | undefined;
  /** When it is asked, on `Date.now()`'s clock. */
  readonly until: number;
  readonly why?: FailureKind | undefined;
  /** The service's own words. */
  readonly reason: string;
}

/** The call the model is writing: its tool, its lines so far, the file it names; since when, on `Date.now()`'s clock. */
export interface Writing {
  readonly tool: string;
  readonly lines: number;
  readonly path?: string;
  readonly began: number;
}

interface Work {
  /** Since when a turn of a session is on its way whose beginning is not in the record yet: the project as it was before is kept first. */
  readonly begun: Readonly<Record<string, number | undefined>>;
  /** By `session:call`: the end of what a running command has printed. */
  readonly tails: Readonly<Record<string, string>>;
  readonly retrying: Readonly<Record<string, Retrying | undefined>>;
  /** Since when the model of a session is thinking, while it does; and how long it did, once it says or does something. */
  readonly thinking: Readonly<Record<string, number | undefined>>;
  readonly thought: Readonly<Record<string, number | undefined>>;
  readonly writing: Readonly<Record<string, Writing | undefined>>;
  /** Since when the words of its answer come, until they are in the record. */
  readonly answering: Readonly<Record<string, number | undefined>>;
  /** By session: its background commands and its members', as last told. */
  readonly jobs: Readonly<Record<string, readonly Job[] | undefined>>;
}

/** How much of a running command's output is held: more than its row ever shows. */
const TAIL = 6000;

export const work = live<Work>({ begun: {}, tails: {}, retrying: {}, thinking: {}, thought: {}, writing: {}, answering: {}, jobs: {} });

/** When the model of a session was last heard from (`Date.now()`): read by the row that says it is slow, followed by nothing. */
const heard = new Map<string, number>();
export const heardAt = (session: string): number | undefined => heard.get(session);

const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => {
  if (!(key in record)) return record;
  const { [key]: _gone, ...rest } = record;
  return rest;
};

/** What the model of a session is at now: thinking, writing a call, or neither. The time it thought is kept until it is in the record. */
function at(session: string, now: number, what: 'thinking' | Omit<Writing, 'began'> | 'words' | 'over'): void {
  const { thinking, thought, writing, answering } = work.get();
  const since = thinking[session];
  if (what === 'words' && answering[session] === undefined) work.set({ answering: { ...answering, [session]: now } });
  if (what === 'over' && answering[session] !== undefined) work.set({ answering: without(answering, session) });
  if (what === 'thinking') {
    if (since === undefined) work.set({ thinking: { ...thinking, [session]: now }, thought: without(thought, session), writing: without(writing, session) });
    return;
  }
  const was = writing[session];
  if (typeof what === 'object') {
    work.set({ writing: { ...writing, [session]: { ...what, began: was?.tool === what.tool ? was.began : now } }, ...(since === undefined ? {} : { thinking: without(thinking, session), thought: { ...thought, [session]: now - since } }) });
    return;
  }
  if (since === undefined && was === undefined && (what === 'words' || thought[session] === undefined)) return;
  work.set({ thinking: without(thinking, session), writing: without(writing, session), thought: what === 'over' ? without(thought, session) : since === undefined ? thought : { ...thought, [session]: now - since } });
}

/** One background command as it stands now, in the list of its session. */
function withJob(jobs: readonly Job[] | undefined, job: Job): readonly Job[] {
  const same = (one: Job): boolean => one.id === job.id && one.member?.session === job.member?.session;
  if (jobs === undefined) return [job];
  return jobs.some(same) ? jobs.map((one) => (same(one) ? job : one)) : [...jobs, job];
}

/** What a notice changes; exported for its test. */
export function hear(notice: Notice, now = Date.now()): void {
  switch (notice.notice) {
    case 'live': {
      const { session, live: event } = notice;
      if (event.kind === 'progress') {
        const key = `${session}:${event.call}`;
        work.set(({ tails }) => ({ tails: { ...tails, [key]: ((tails[key] ?? '') + event.text).slice(-TAIL) } }));
        return;
      }
      heard.set(session, now);
      at(session, now, event.kind === 'writing' ? { tool: event.tool, lines: event.lines, ...(event.path === undefined ? {} : { path: event.path }) } : event.kind === 'retry' ? 'over' : event.part.type === 'think' ? 'thinking' : 'words');
      if (event.kind === 'retry') work.set(({ retrying }) => ({ retrying: { ...retrying, [session]: { attempt: event.attempt, of: event.of, since: event.since, until: now + event.inMs, why: event.why, reason: event.reason } } }));
      else if (work.get().retrying[session] !== undefined) work.set(({ retrying }) => ({ retrying: without(retrying, session) }));
      return;
    }
    case 'fact': {
      const { session, line } = notice;
      // The person's own commands say nothing of the model.
      if (line.kind === 'command-end') work.set(({ tails }) => ({ tails: without(tails, `${session}:${line.id}`) }));
      if (line.kind === 'command' || line.kind === 'command-end') return;
      heard.set(session, now);
      if (line.kind === 'turn-start') work.set(({ begun }) => ({ begun: without(begun, session) }));
      if (line.kind === 'call' || line.kind === 'turn-end' || (line.kind === 'said' && line.who === 'agent')) at(session, now, 'over');
      if (line.kind === 'result') work.set(({ tails }) => ({ tails: without(tails, `${session}:${line.call}`) }));
      // Answered, or given up: either way it is not being asked again now.
      else if ((line.kind === 'model' || line.kind === 'turn-end') && work.get().retrying[session] !== undefined) work.set(({ retrying }) => ({ retrying: without(retrying, session) }));
      return;
    }
    case 'turn': {
      const { session, running } = notice;
      work.set(({ begun }) => ({ begun: running ? { ...begun, [session]: now } : without(begun, session) }));
      return;
    }
    case 'job':
      work.set(({ jobs }) => ({ jobs: { ...jobs, [notice.job.session]: withJob(jobs[notice.job.session], notice.job) } }));
      return;
    default:
  }
}
onNotice((notice) => hear(notice));
// The service is back, or another in its place: what was under way is told anew, and what ended with it is told by no
// one. The background commands of the tabs are asked for as each session is read again.
onConnected(() => {
  const here = new Set(getState().tabs.map(leadOf));
  work.set(({ jobs }) => ({ begun: {}, tails: {}, retrying: {}, thinking: {}, thought: {}, writing: {}, answering: {}, jobs: Object.fromEntries(Object.entries(jobs).filter(([session]) => here.has(session))) }));
});
onRead((session) => {
  const lead = leadOf(session);
  if (work.get().jobs[lead] !== undefined) void refreshJobs(lead);
});

/** The background commands of one session, or of every session open in the service. */
export async function refreshJobs(session?: string): Promise<void> {
  const answer = await actions.ask({ kind: 'jobs', ...(session === undefined ? {} : { session }) });
  if (!('jobs' in answer)) return;
  if (session !== undefined) return work.set(({ jobs }) => ({ jobs: { ...jobs, [session]: answer.jobs } }));
  const all: Record<string, Job[]> = {};
  for (const job of answer.jobs) (all[job.session] ??= []).push(job);
  work.set({ jobs: all });
}

/** Whether there was anything to do it to; what went wrong is said. */
async function done(asked: Parameters<typeof actions.askOf>[0]): Promise<boolean> {
  const answer = await actions.askOf(asked);
  actions.fail(t('操作未完成'), failure(answer));
  return 'done' in answer && answer.done;
}

export const stopStep = (session: string, call: string): Promise<boolean> => done({ kind: 'stop-step', session, call });
export const toBackground = (session: string, call: string): Promise<boolean> => done({ kind: 'background-step', session, call });
export const retryNow = (session: string): Promise<boolean> => done({ kind: 'retry-now', session });
/** The turn that failed, from where it stood. */
export const retryTurn = (session: string): Promise<boolean> => done({ kind: 'retry-turn', session });
/** The turn that was cut off, in a new one that tells the model so. `later`: by itself at the time the model service gave; false: no longer. */
export const continueTurn = (session: string, later?: boolean): Promise<boolean> => done({ kind: 'continue-turn', session, ...(later === undefined ? {} : { later }) });
/** The person runs a command themselves in a session's project. False: it was not run. */
export async function runOwn(command: string, session: string): Promise<boolean> {
  const problem = failure(await actions.askOf({ kind: 'run-command', session, command }));
  actions.fail(t('命令未运行'), problem);
  return problem === undefined;
}
export const stopOwn = (session: string, command: string): Promise<boolean> => done({ kind: 'stop-command', session, command });
/** A background command, in the session that runs it. */
export const stopJob = (job: Job): Promise<boolean> => done({ kind: 'stop-job', session: job.member?.session ?? job.session, job: job.id });

/** A piece of a long output, from its end back. */
export async function outputOf(from: { readonly session: string; readonly file?: string; readonly job?: string }, before?: number): Promise<OutputPiece | string> {
  const answer = await actions.ask({ kind: 'output', ...from, ...(before === undefined ? {} : { before }) });
  return 'output' in answer ? answer.output : (failure(answer) ?? '');
}

/** The lead of a member's session, or the session itself: whose members and jobs these are. */
export const leadOf = (session: string): string => getState().sessions[session]?.member?.lead ?? session;
