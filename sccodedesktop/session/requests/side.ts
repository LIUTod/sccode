/**
 * The host's part of one area: the side question (`../side.ts`) and the words kept for after the turn at work
 * (`../later.ts`). What cannot be taken back is the lock's (`hands/lock/danger.ts`); commands and finding in a session
 * are the window's own.
 */

import type { Line } from '@sccode/home/format';
import type { Live } from '@sccode/kernel';

import type { Attachment } from '../protocol.ts';
import type { Session } from '../session.ts';
import { openSide, type Side } from '../side.ts';
import type { HostArea, HostParts } from './kit.ts';

/** Words waiting for after the turn, as a face shows them. */
export interface LaterView {
  readonly n: number;
  readonly text: string;
  /** Pictures and files that go with them. */
  readonly files: number;
}

export type Requests =
  /** A question asked beside a session, answered on its own; `aside`: one that goes on from that one. */
  | { readonly kind: 'aside'; readonly session: string; readonly text: string; readonly aside?: string }
  /** Stops its answer; the session's own turn goes on. */
  | { readonly kind: 'aside-stop'; readonly aside: string }
  /** Makes a session of its own of it. */
  | { readonly kind: 'aside-keep'; readonly aside: string }
  /** Words for after the turn at work: added, taken back, or said now; answered with those waiting. */
  | { readonly kind: 'later'; readonly session: string; readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number };
export type Answers = { readonly aside: string } | { readonly kept: string } | { readonly later: readonly LaterView[]; readonly gone?: true };
export type Notices =
  /** A side question at work: each fact of its record as it is written, and its words as they come. */
  | { readonly notice: 'aside'; readonly session: string; readonly aside: string; readonly line?: Line; readonly live?: Live }
  /** The words waiting for after the turn changed: one was sent, or taken back. */
  | { readonly notice: 'later'; readonly session: string; readonly later: readonly LaterView[] };

/** How long an answer's words are gathered before they are told: one frame. */
const GATHER_MS = 16;

const laterOf = (session: Session): LaterView[] => session.later().map((one) => ({ n: one.n, text: one.text, files: one.parts?.length ?? 0 }));

export function side(parts: HostParts): HostArea<Requests, Answers> {
  /** The side questions open now, one a session: a new one takes the place of the last. */
  const open = new Map<string, Side>();
  const known = (id: string): Side => {
    const found = open.get(id);
    if (found === undefined) throw new Error(`there is no side question ${id}`);
    return found;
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
        parts.tell({ notice: 'aside', session: session.id, aside: made.id, ...(event.kind === 'line' ? { line: event.line } : { live: event.live }) });
        if (event.kind === 'line' && event.line.kind === 'model') parts.spentBeside(session.id);
      },
      parts.now,
    );
    open.set(made.id, made);
    return made;
  };

  return {
    kinds: ['aside', 'aside-stop', 'aside-keep', 'later'],
    async handle(request) {
      switch (request.kind) {
        case 'aside': {
          if (request.text.trim() === '') throw new Error('say what to ask');
          const asked = request.aside === undefined ? await begin(parts.known(request.session)) : known(request.aside);
          void asked.ask(request.text);
          return { aside: asked.id };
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
          const session = of === undefined ? parts.known(request.session) : parts.known(of.lead).at(request.session);
          const { add } = request;
          // A member that is not at work: nothing waits to be said to it.
          if (session === undefined && add === undefined) return { later: [] };
          if (session === undefined) throw new Error(`member ${of!.name} is not at work`);
          if (add !== undefined) session.sayLater(add.text, parts.attach(session, add.attachments ?? []));
          const named = request.drop ?? request.say;
          // Not waiting any more: they went as the person reached for them.
          const gone = named !== undefined && session.takeLater(named, request.drop === undefined) === undefined;
          return { later: laterOf(session), ...(gone ? { gone } : {}) };
        }
      }
    },
    heard(session, event) {
      const [from, its] = event.kind === 'member' ? [session.at(event.member), event.event] : [session, event];
      if (its.kind === 'later' && from !== undefined) parts.tell({ notice: 'later', session: from.id, later: laterOf(from) });
    },
    async leaves(session) {
      for (const [id, one] of open) {
        if (one.session !== session) continue;
        open.delete(id);
        await one.close();
      }
    },
    async close() {
      for (const one of open.values()) await one.close();
      open.clear();
    },
  };
}
