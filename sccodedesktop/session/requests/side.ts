/**
 * The host's part of one area: the side question (`../side.ts`) and the words said while a turn is at work, those kept
 * for after it (`../later.ts`) and those that wait for its next question (`../spoken.ts`). What cannot be taken back is the lock's (`hands/lock/danger.ts`); commands and finding in a session
 * are the window's own.
 */

import { basename } from 'node:path';

import type { Line, Part } from '@sccode/home/format';
import type { Live } from '@sccode/kernel';

import type { Attachment } from '../protocol.ts';
import { withParts, type Session } from '../session.ts';
import { openSide, type Side } from '../side.ts';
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
  /** A question asked beside a session, answered on its own; `aside`: one that goes on from that one. */
  | { readonly kind: 'aside'; readonly session: string; readonly text: string; readonly aside?: string }
  /** Stops its answer; the session's own turn goes on. */
  | { readonly kind: 'aside-stop'; readonly aside: string }
  /** Makes a session of its own of it. */
  | { readonly kind: 'aside-keep'; readonly aside: string }
  /** Words for after the turn at work: added, taken back (then given with the answer), or said now, into that turn; `now` as well: and read now (`hear-now`). Answered with those waiting. */
  | { readonly kind: 'later'; readonly session: string; readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number; readonly now?: true }
  /** Words said to the turn at work are taken back, by when they were said (`Spoken.at`); not once the model has them. */
  | { readonly kind: 'unsay'; readonly session: string; readonly at: string }
  /** Those that wait for its next question are read now (`Session.hearNow`). */
  | { readonly kind: 'hear-now'; readonly session: string };
export type Answers =
  | { readonly aside: string }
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
  /** The side questions open now, one a session: a new one takes the place of the last. */
  const open = new Map<string, Side>();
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

  const begin = async (session: Session): Promise<Side> => {
    for (const [id, one] of open) {
      if (one.session !== session.id) continue;
      open.delete(id);
      await one.close();
    }
    let held: { type: 'text' | 'think'; text: string } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = (): void => {
      clearTimeout(timer);
      timer = undefined;
      if (held === undefined) return;
      const part = held;
      held = undefined;
      parts.tell({ notice: 'aside', session: session.id, aside: made.id, live: { kind: 'delta', part } });
    };
    const made = openSide(
      session.aside(),
      (event) => {
        if (event.kind === 'live' && event.live.kind === 'delta' && (event.live.part.type === 'text' || event.live.part.type === 'think')) {
          const { type, text } = event.live.part;
          if (held !== undefined && held.type !== type) flush();
          held = { type, text: (held?.text ?? '') + text };
          timer ??= setTimeout(flush, GATHER_MS);
          return;
        }
        // Its words before what follows them.
        flush();
        parts.tell({ notice: 'aside', session: session.id, aside: made.id, ...(event.kind === 'line' ? { line: event.line } : event.kind === 'live' ? { live: event.live } : { problem: event.why }) });
        if (event.kind === 'line' && event.line.kind === 'model') parts.spentBeside(session.id);
      },
      parts.now,
    );
    open.set(made.id, made);
    return made;
  };

  return {
    kinds: ['aside', 'aside-stop', 'aside-keep', 'later', 'unsay', 'hear-now'],
    async handle(request) {
      switch (request.kind) {
        case 'aside': {
          if (request.text.trim() === '') throw new Error('say what to ask');
          const asking = (asked: Side): { readonly aside: string } => {
            void asked.ask(request.text);
            return { aside: asked.id };
          };
          return request.aside === undefined ? inTurn(request.session, async () => asking(await begin(parts.known(request.session)))) : asking(known(request.aside));
        }
        case 'aside-stop':
          known(request.aside).stop();
          return { aside: request.aside };
        case 'aside-keep': {
          const its = known(request.aside);
          const kept = its.keep();
          open.delete(request.aside);
          parts.spentBeside(its.session);
          return { kept };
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
      for (const [id, one] of open) {
        if (one.session !== session) continue;
        open.delete(id);
        await one.close();
      }
    },
    async close() {
      await Promise.allSettled(beginning.values());
      for (const one of open.values()) await one.close();
      open.clear();
    },
  };
}
