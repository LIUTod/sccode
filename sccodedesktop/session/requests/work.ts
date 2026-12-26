/**
 * The host's part of one area: steps as they run, background commands, failures and retries. The person's hand on one
 * step (stopped alone, moved to the background), on a background command, and on a failed turn; and whole outputs, a
 * piece at a time.
 */

import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { JobView } from '@sccode/hands';
import { sessionFolder } from '@sccode/home/store';

import type { Composition, Told } from '../composition.ts';
import type { Session } from '../session.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { Composition, Told } from '../composition.ts';

/** A background command as a face shows it: whose it is, and how it stands. */
export interface JobSeen extends JobView {
  /** The session that shows it: the person's own. */
  readonly session: string;
  /** The member of that session that runs it, by its name, and that member's session. */
  readonly member?: { readonly name: string; readonly session: string };
}

/** A piece of an output, and where in it: bytes `from` to `to` of `size`. */
export interface OutputPiece {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly size: number;
}

export type Requests =
  /** The person stops one running step; its turn goes on, and the model is told who stopped it. */
  | { readonly kind: 'stop-step'; readonly session: string; readonly call: string }
  /** The person moves a running command to the background: its call comes back, the command goes on as a job. */
  | { readonly kind: 'background-step'; readonly session: string; readonly call: string }
  /** Background commands, running and ended: a session's (its members' with it), or those of every session open now. */
  | { readonly kind: 'jobs'; readonly session?: string }
  /** The person stops a background command, and everything it started. */
  | { readonly kind: 'stop-job'; readonly session: string; readonly job: string }
  /**
   * The person runs a command themselves in the session's project (`session/ownrun.ts`): beside any turn, without the
   * lock; answered at once with its name. It is in the record as it begins and as it ends, and what it prints is told
   * as `live` progress by that name. And they stop one.
   */
  | { readonly kind: 'run-command'; readonly session: string; readonly command: string }
  | { readonly kind: 'stop-command'; readonly session: string; readonly command: string }
  /** The person asks a failed turn again, from where it stood. */
  | { readonly kind: 'retry-turn'; readonly session: string }
  /**
   * The person has the last turn go on, cut off by the program's end or by the model service: in a turn of its own that
   * tells the model so (`session/cutoff.ts`). `later`: not now but by itself, at the time the service gave; false: no longer.
   */
  | { readonly kind: 'continue-turn'; readonly session: string; readonly later?: boolean }
  /** The model service is asked again now, not when the wait is over. */
  | { readonly kind: 'retry-now'; readonly session: string }
  /** What a session's context is made of, by kind; without an answer before the first question to the model. */
  | { readonly kind: 'composition'; readonly session: string }
  /** What the model is told before the conversation, for the files of instructions in it (`toldfiles.ts`); a window does not show it. */
  | { readonly kind: 'told'; readonly session: string }
  /**
   * A piece of a long output a session kept (`files/<hash>.txt`), or of a job's: the last one, or the one that ends at
   * byte `before`. Long ones run to tens of megabytes, more than a face should be given at once.
   */
  | { readonly kind: 'output'; readonly session: string; readonly file?: string; readonly job?: string; readonly before?: number };

export type Answers =
  | { readonly jobs: readonly JobSeen[] }
  | { readonly output: OutputPiece }
  | { readonly command: string }
  | { readonly composition?: Composition }
  | { readonly told?: Told }
  /** Whether there was anything to do it to: a step may end as the person reaches for it. */
  | { readonly done: boolean };

export type Notices =
  /** A background command as it stands: it started, printed (a few times a second at most), or ended. */
  { readonly notice: 'job'; readonly job: JobSeen };

/** The most one piece of an output holds. */
export const PIECE_BYTES = 256 * 1024;

/** The piece of a file that ends at `before` (its end by default), cut where a character and, when it can, a line begins. */
export function pieceOf(path: string, before?: number): OutputPiece {
  const size = statSync(path).size;
  const to = Math.max(0, Math.min(before ?? size, size));
  let from = Math.max(0, to - PIECE_BYTES);
  const bytes = Buffer.alloc(to - from);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, bytes, 0, bytes.length, from);
  } finally {
    closeSync(fd);
  }
  let start = 0;
  if (from > 0) {
    const line = bytes.indexOf(0x0a);
    // A line longer than half a piece is cut where a character begins instead.
    if (line >= 0 && line < bytes.length / 2) start = line + 1;
    else while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start += 1;
  }
  from += start;
  return { text: bytes.subarray(start).toString('utf8'), from, to, size };
}

/** Begun, or refused with why; how it ends is told as any turn's end is. */
const begun = (session: Session, turn: Promise<unknown>): Promise<{ readonly done: true }> =>
  new Promise((done, refused) => {
    // It may be over at once: there was only something left to write.
    turn.then(() => done({ done: true }), refused);
    queueMicrotask(() => session.running && done({ done: true }));
  });

export function work(parts: HostParts): HostArea<Requests, Answers> {
  /** The session a step or a job is in: one open now, or a member's, reached through its lead. */
  const reached = (id: string): Session => {
    const of = parts.leadOf(id);
    if (of === undefined) return parts.known(id);
    const member = parts.known(of.lead).at(id);
    if (member === undefined) throw new Error(`member ${of.name} is not at work`);
    return member;
  };
  const jobsOf = (session: Session): JobSeen[] => [
    ...session.jobList().map((job) => ({ ...job, session: session.id })),
    ...session.members().flatMap((member) => (session.at(member.session)?.jobList() ?? []).map((job) => ({ ...job, session: session.id, member: { name: member.name, session: member.session } }))),
  ];
  return {
    kinds: ['stop-step', 'background-step', 'jobs', 'stop-job', 'run-command', 'stop-command', 'retry-turn', 'continue-turn', 'retry-now', 'output', 'composition', 'told'],
    handle(request) {
      switch (request.kind) {
        case 'stop-step':
          return { done: reached(request.session).steps.stop(request.call) };
        case 'background-step':
          return { done: reached(request.session).steps.background(request.call) };
        case 'jobs':
          return { jobs: (request.session === undefined ? parts.sessions() : [parts.known(request.session)]).flatMap(jobsOf) };
        case 'stop-job':
          return { done: reached(request.session).stopJob(request.job) };
        case 'run-command': {
          if (request.command.trim() === '') throw new Error('there is no command');
          return { command: parts.known(request.session).runOwn(request.command) };
        }
        case 'stop-command':
          return { done: parts.known(request.session).stopOwn(request.command) };
        case 'retry-turn': {
          const session = parts.known(request.session);
          return begun(session, session.again());
        }
        case 'continue-turn': {
          const session = parts.known(request.session);
          if (request.later === undefined) return begun(session, session.goOn());
          session.goOnLater(request.later);
          return { done: true };
        }
        case 'retry-now':
          return { done: reached(request.session).askNow() };
        case 'composition': {
          const made = reached(request.session).composition();
          return made === undefined ? {} : { composition: made };
        }
        case 'told': {
          const told = reached(request.session).told();
          return told === undefined ? {} : { told };
        }
        case 'output': {
          const { files } = sessionFolder(parts.home, request.session);
          // Only what the session kept, by the name it was kept under: never a way to read any file.
          const name = request.job !== undefined && /^c\d+(?:\.\d+)+$/.test(request.job) ? join('jobs', `${request.job}.txt`) : request.file !== undefined && /^files\/[0-9a-f]{64}(\.[a-z]+)?$/.test(request.file) ? request.file.slice('files/'.length) : undefined;
          if (name === undefined) throw new Error('that is not an output a session keeps');
          const path = join(files, name);
          if (!existsSync(path)) throw new Error('the output is not there any more');
          return { output: pieceOf(path, request.before) };
        }
      }
    },
    heard(session, event) {
      if (event.kind === 'job') parts.tell({ notice: 'job', job: { ...event.job, session: session.id } });
      else if (event.kind === 'member' && event.event.kind === 'job') {
        const name = session.members().find((one) => one.session === event.member)?.name ?? '';
        parts.tell({ notice: 'job', job: { ...event.event.job, session: session.id, member: { name, session: event.member } } });
      }
    },
  };
}
