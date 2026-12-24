/**
 * The DevTools protocol over the browser's pipe: JSON messages ended by a NUL byte, in and out. What is heard goes to
 * the session it belongs to (a page, a frame of another site), or to the browser's own.
 */

import type { Readable, Writable } from 'node:stream';

export type Params = Readonly<Record<string, unknown>>;
export type Heard = (method: string, params: Params) => void;

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Params;
  readonly result?: Params;
  readonly error?: { readonly message: string };
  readonly sessionId?: string;
}

/** The browser's own session: what is not about one page. */
export const BROWSER = '';

export class Cdp {
  readonly #to: Writable;
  #next = 0;
  readonly #waiting = new Map<number, { readonly session: string; readonly done: (result: Params) => void; readonly fail: (error: Error) => void }>();
  readonly #listeners = new Map<string, Heard>();
  #gone: string | undefined;

  constructor(to: Writable, from: Readable) {
    this.#to = to;
    // Pieces of the message coming in: joined once its end is there, however long it is (a picture).
    let held: Buffer[] = [];
    from.on('data', (chunk: Buffer) => {
      let start = 0;
      for (let end = chunk.indexOf(0); end !== -1; end = chunk.indexOf(0, start)) {
        const piece = chunk.subarray(start, end);
        const whole = held.length === 0 ? piece : Buffer.concat([...held, piece]);
        held = [];
        start = end + 1;
        this.#take(JSON.parse(whole.toString('utf8')) as Message);
      }
      if (start < chunk.length) held.push(chunk.subarray(start));
    });
    from.on('error', () => {});
    to.on('error', () => {});
  }

  #take(message: Message): void {
    if (message.id !== undefined) {
      const waiting = this.#waiting.get(message.id);
      this.#waiting.delete(message.id);
      if (message.error !== undefined) waiting?.fail(new Error(message.error.message));
      else waiting?.done(message.result ?? {});
      return;
    }
    if (message.method !== undefined) this.#listeners.get(message.sessionId ?? BROWSER)?.(message.method, message.params ?? {});
  }

  send(method: string, params: Params = {}, session: string = BROWSER): Promise<Params> {
    if (this.#gone !== undefined) return Promise.reject(new Error(this.#gone));
    this.#next += 1;
    const id = this.#next;
    return new Promise((done, fail) => {
      this.#waiting.set(id, { session, done, fail });
      this.#to.write(`${JSON.stringify({ id, method, params, ...(session === BROWSER ? {} : { sessionId: session }) })}\0`);
    });
  }

  /** Sent, and nothing depends on how it went (a page may be gone by then). */
  tell(method: string, params: Params = {}, session: string = BROWSER): void {
    this.send(method, params, session).catch(() => {});
  }

  hear(session: string, listener: Heard): void {
    this.#listeners.set(session, listener);
  }

  /** A session is over (its page closed): what waited on it fails, as the browser will not answer it. */
  drop(session: string): void {
    this.#listeners.delete(session);
    for (const [id, waiting] of this.#waiting) {
      if (waiting.session !== session) continue;
      this.#waiting.delete(id);
      waiting.fail(new Error('the page is gone'));
    }
  }

  /** The browser is gone: every request waiting, and every later one, fails with why. */
  end(why: string): void {
    this.#gone ??= why;
    for (const waiting of this.#waiting.values()) waiting.fail(new Error(why));
    this.#waiting.clear();
    this.#listeners.clear();
  }
}
