/**
 * The host's part of one area: the side question (`../side.ts`) and the words said while a turn is at work, those kept
 * for after it (`../later.ts`) and those that wait for its next question (`../spoken.ts`). What cannot be taken back is the lock's (`hands/lock/danger.ts`); commands and finding in a session
 * are the window's own.
 */

import { basename } from 'node:path';

import type { Line, Part } from '@sccode/home/format';
import { listSessions } from '@sccode/home/store';
import type { Live } from '@sccode/kernel';

import type { Attachment } from '../protocol.ts';
import { withParts, type Session } from '../session.ts';
import { openSide, readSide, rowOf, sidesOf, type AsideGround, type AsideRow, type Side, type SideEvent } from '../side.ts';
import { partsOf } from '../transcript.ts';
import type { HostArea, HostParts } from './kit.ts';

/** Words waiting for after the turn, as a face shows them. */
export interface LaterView {
  readonly n: number;
  readonly text: string;
  /** Pictures and files that go with them: how many, and with the words as the record will have them. */
  readonly files: number;
  readonly parts: readonly Part[];
}

/** Words taken back, and what went with them as a face sends it. */
interface Back {
  readonly text: string;
  readonly attachments: readonly Attachment[];
}

export type Requests =
  /** A question asked beside a session, answered on its own; `aside`: one that goes on from that one, of now or of before. */
  | { readonly kind: 'aside'; readonly session: string; readonly text: string; readonly aside?: string }
  /** Stops its answer; the session's own turn goes on. */
  | { readonly kind: 'aside-stop'; readonly aside: string }
  /** Makes a session of its own of it; `session`: beside which it was asked, for one of before. */
  | { readonly kind: 'aside-keep'; readonly aside: string; readonly session?: string }
  /** Those asked beside a session, ever, the latest first; and the record of one. */
  | { readonly kind: 'asides'; readonly session: string }
  | { readonly kind: 'aside-read'; readonly session: string; readonly aside: string }
  /** Words for after the turn at work: added, taken back (then given with the answer), or said now, into that turn; `now` as well: and read now (`hear-now`). Answered with those waiting. */
  | { readonly kind: 'later'; readonly session: string; readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number; readonly now?: true }
  /** Words said to the turn at work are taken back, by when they were said (`Spoken.at`); not once the model has them. */
  | { readonly kind: 'unsay'; readonly session: string; readonly at: string }
  /** Those that wait for its next question are read now (`Session.hearNow`). */
  | { readonly kind: 'hear-now'; readonly session: string };
export type Answers =
  | { readonly aside: string }
  | { readonly asides: readonly (AsideRow & { readonly running: boolean })[] }
  /** `soFar`: its words that are not in the record yet. */
  | { readonly aside: string; readonly record: readonly Line[]; readonly soFar: string }
  | { readonly kept: string }
  | ({ readonly later: readonly LaterView[]; readonly gone?: true; readonly waits?: 'step' } & Partial<Back>)
  | { readonly back: false }
  | ({ readonly back: true } & Back)
  /** What they wait for all the same: a step that cannot be half done. */
  | { readonly waits?: 'step' };
export type Notices =
  /** A side question at work: each fact of its record as it is written, and its words as they come. `problem`: it is over, its record not to be written, and why. */
  | { readonly notice: 'aside'; readonly session: string; readonly aside: string; readonly line?: Line; readonly live?: Live; readonly problem?: string }
  /** The words waiting for after the turn changed: one was sent, or taken back. */
  | { readonly notice: 'later'; readonly session: string; readonly later: readonly LaterView[] };

/** How long an answer's words are gathered before they are told: one frame. */
const GATHER_MS = 16;

const laterOf = (session: Session): LaterView[] => session.later().map((one) => ({ n: one.n, text: one.text, files: one.parts?.length ?? 0, parts: partsOf(withParts(one.text, one.parts)) }));

/** Parts that went with words, as a face sends them: by the copy the session keeps, or by the place of a file too large to be copied. */
const attachmentsOf = (session: string, parts: readonly Part[] = []): Attachment[] =>
  parts.flatMap((part): Attachment[] => {
    if (part.type === 'think') return [];
    if (part.type === 'text') return [{ name: part.name ?? '', text: part.text }];
    return [part.path.startsWith('files/') ? { name: part.name ?? basename(part.path), session, kept: part.path } : { path: part.path }];
  });
const backOf = (session: string, { text, parts }: { readonly text: string; readonly parts?: readonly Part[] }): Back => ({ text, attachments: attachmentsOf(session, parts) });

export function side(parts: HostParts): HostArea<Requests, Answers> {
  /**
   * The side questions open now: those being answered, and of each session the last one asked or gone on with, which
   * the next words may follow. Any other is in its record only, and opened from that when it is gone on with.
   */
  const open = new Map<string, Side>();
  const latest = new Map<string, string>();
  /** The words of an answer that its record does not have yet. */
  const lives = new Map<string, string>();
  const known = (id: string): Side => {
    const found = open.get(id);
    if (found === undefined) throw new Error(`there is no side question ${id}`);
    return found;
  };

  /** One of the person's own, or a member's while that is at work. */
  const at = (id: string): Session | undefined => {
    const of = parts.leadOf(id);
    return of === undefined ? parts.known(id) : parts.known(of.lead).at(id);
  };

  /** By session: a new one begins once the one asked for before it has, so the last asked is the one that stays. */
  const beginning = new Map<string, Promise<unknown>>();
  const inTurn = <T>(session: string, begins: () => Promise<T>): Promise<T> => {
    const its = (beginning.get(session) ?? Promise.resolve()).then(begins, begins);
    beginning.set(session, its);
    const over = (): void => void (beginning.get(session) === its && beginning.delete(session));
    its.then(over, over);
    return its;
  };

  /** Let go of, unless it is being answered or is the one that may be followed. */
  const letGo = async (one: Side): Promise<void> => {
    if (open.get(one.id) !== one || one.running || latest.get(one.session) === one.id) return;
    open.delete(one.id);
    lives.delete(one.id);
    await one.close();
  };
  const closeAll = async (which: (one: Side) => boolean): Promise<void> => {
    for (const [id, one] of open) {
      if (!which(one)) continue;
      open.delete(id);
      lives.delete(id);
      await one.close();
    }
  };

  /** Opened beside a session: a new one, or one of before (`had`). The one that was last is let go of. */
  const begin = async (session: Session, had?: string): Promise<Side> => {
    // Closed and opened again meanwhile, the session is the one open now.
    const asItStands = (): AsideGround => (parts.sessions().find((one) => one.id === session.id) ?? session).aside();
    const made = openSide(session.aside(), (event) => heard(made, event), parts.now, undefined, had, asItStands);
    open.set(made.id, made);
    await comesLast(made);
    return made;
  };
  const comesLast = async (one: Side): Promise<void> => {
    const before = open.get(latest.get(one.session) ?? '');
    latest.set(one.session, one.id);
    if (before !== undefined) await letGo(before);
  };
  const waiting = new Map<string, { type: 'text' | 'think'; text: string; timer: ReturnType<typeof setTimeout> }>();
  const flush = (its: Side): void => {
    const part = waiting.get(its.id);
    if (part === undefined) return;
    waiting.delete(its.id);
    clearTimeout(part.timer);
    parts.tell({ notice: 'aside', session: its.session, aside: its.id, live: { kind: 'delta', part: { type: part.type, text: part.text } } });
  };
  const heard = (its: Side, event: SideEvent): void => {
    if (event.kind === 'live' && event.live.kind === 'delta' && (event.live.part.type === 'text' || event.live.part.type === 'think')) {
      const { type, text } = event.live.part;
      if (type === 'text') lives.set(its.id, (lives.get(its.id) ?? '') + text);
      const held = waiting.get(its.id);
      if (held?.type === type) held.text += text;
      else {
        flush(its);
        waiting.set(its.id, { type, text, timer: setTimeout(() => flush(its), GATHER_MS) });
      }
      return;
    }
    // Its words before what follows them.
    flush(its);
    // In the record now, or broken off and asked for again from its start.
    if (event.kind === 'live' ? event.live.kind === 'retry' : event.kind === 'line' && (event.line.kind === 'turn-end' || (event.line.kind === 'said' && event.line.who === 'agent'))) lives.delete(its.id);
    parts.tell({ notice: 'aside', session: its.session, aside: its.id, ...(event.kind === 'line' ? { line: event.line } : event.kind === 'live' ? { live: event.live } : { problem: event.why }) });
    if (event.kind === 'line' && event.line.kind === 'model') parts.spentBeside(its.session);
  };

  /** One asked beside a session, now or before; opened from its record where it is not open. */
  const there = async (session: string, id: string): Promise<Side> => {
    const now = open.get(id);
    if (now?.session === session) {
      await comesLast(now);
      return now;
    }
    if (readSide(parts.home, session, id) === undefined) throw new Error(`there is no side question ${id}`);
    return begin(parts.known(session), id);
  };

  return {
    kinds: ['aside', 'aside-stop', 'aside-keep', 'asides', 'aside-read', 'later', 'unsay', 'hear-now'],
    async handle(request) {
      switch (request.kind) {
        case 'aside': {
          if (request.text.trim() === '') throw new Error('say what to ask');
          return inTurn(request.session, async () => {
            const asked = request.aside === undefined ? await begin(parts.known(request.session)) : await there(request.session, request.aside);
            void asked.ask(request.text);
            void asked.rest().then(() => letGo(asked));
            return { aside: asked.id };
          });
        }
        case 'aside-stop':
          known(request.aside).stop();
          return { aside: request.aside };
        case 'aside-keep': {
          const { aside, session } = request;
          const its = session === undefined || open.has(aside) ? known(aside) : await inTurn(session, () => there(session, aside));
          const kept = its.keep();
          open.delete(aside);
          parts.spentBeside(its.session);
          return { kept };
        }
        case 'asides': {
          const its = sidesOf(parts.home, request.session);
          const rows = listSessions(its).flatMap((id) => {
            const lines = open.get(id)?.lines() ?? readSide(parts.home, request.session, id) ?? [];
            const row = rowOf(id, lines);
            // Its end is told a moment before it is at rest.
            const ended = lines.findLast((line) => line.kind === 'turn-start' || line.kind === 'turn-end')?.kind === 'turn-end';
            return row === undefined ? [] : [{ ...row, running: open.get(id)?.running === true && !ended }];
          });
          return { asides: rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) };
        }
        case 'aside-read': {
          const { session, aside } = request;
          const its = open.get(aside)?.session === session ? open.get(aside) : undefined;
          // What was heard is told first, so what is told after follows this.
          if (its !== undefined) flush(its);
          const lines = its?.lines() ?? readSide(parts.home, session, aside);
          if (lines === undefined) throw new Error(`there is no side question ${aside}`);
          return { aside, record: lines, soFar: lives.get(aside) ?? '' };
        }
        case 'later': {
          const of = parts.leadOf(request.session);
          const session = at(request.session);
          const { add } = request;
          // A member that is not at work: nothing waits to be said to it.
          if (session === undefined && add === undefined) return { later: [] };
          if (session === undefined) throw new Error(`member ${of!.name} is not at work`);
          if (add !== undefined) session.sayLater(add.text, parts.attach(session, add.attachments ?? []));
          const named = request.drop ?? request.say;
          // Not waiting any more: they went as the person reached for them.
          const taken = named === undefined ? undefined : session.takeLater(named, request.drop === undefined);
          const waits = taken !== undefined && request.drop === undefined && request.now === true ? session.hearNow() : undefined;
          return { later: laterOf(session), ...(named !== undefined && taken === undefined ? { gone: true } : {}), ...(taken === undefined || request.drop === undefined ? {} : backOf(session.id, taken)), ...(waits === undefined ? {} : { waits }) };
        }
        case 'unsay': {
          const of = parts.leadOf(request.session);
          const back = of === undefined ? parts.known(request.session).unsay(request.at) : parts.known(of.lead).unsayMember(request.session, request.at);
          return back === undefined ? { back: false } : { back: true, ...backOf(request.session, back) };
        }
        case 'hear-now': {
          const waits = at(request.session)?.hearNow();
          return waits === undefined ? {} : { waits };
        }
      }
    },
    heard(session, event) {
      const [from, its] = event.kind === 'member' ? [session.at(event.member), event.event] : [session, event];
      if (its.kind === 'later' && from !== undefined) parts.tell({ notice: 'later', session: from.id, later: laterOf(from) });
    },
    async leaves(session) {
      await beginning.get(session)?.catch(() => {});
      await closeAll((one) => one.session === session);
      latest.delete(session);
    },
    async close() {
      await Promise.allSettled(beginning.values());
      await closeAll(() => true);
    },
  };
}
