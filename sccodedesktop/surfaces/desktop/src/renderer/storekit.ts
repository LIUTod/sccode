/** The window's store under Node, against a service that answers when the test says so. */

import { afterEach, beforeEach, vi } from 'vitest';

export interface Asked {
  readonly id: number;
  readonly kind: string;
  readonly session?: string;
}

/** One way to the service: what was asked over it, and what it says back. */
export class Port {
  readonly asked: Asked[] = [];
  onmessage: ((event: { data: unknown }) => void) | undefined;
  postMessage(message: Asked): void {
    this.asked.push(message);
  }
  start(): void {}
  close(): void {}
  give(data: unknown): void {
    this.onmessage?.({ data });
  }
}

export const heard = new Map<string, Set<(event: unknown) => void>>();
export const kept = new Map<string, string>();
export const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

/** What a request is answered with, when nothing else is said for it. */
const usual = (request: Asked): object => {
  switch (request.kind) {
    case 'sessions':
      return { sessions: [] };
    case 'projects':
      return { projects: [] };
    case 'questions':
      return { questions: [] };
    case 'open':
      return { session: request.session, lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work' }, { line: 1, at: '2026-01-01T00:00:01Z', kind: 'turn-start' }], running: false, mode: 'careful', model: 'main (m)', window: 1000 };
    default:
      return {};
  }
};
/** Answers all there is and all that follows from it: but what `held` names, with why not where `wrong` says so, and with what `said` has for its kind; or all of it as `says` has it, which refuses what it has nothing for. */
export async function answers(port: Port, { held = () => false, wrong = () => undefined, said = {}, says }: { readonly held?: (request: Asked) => boolean; readonly wrong?: (request: Asked) => string | undefined; readonly said?: Readonly<Record<string, object>>; readonly says?: (request: Asked) => object | undefined } = {}): Promise<void> {
  for (let quiet = 0; quiet < 3; ) {
    const at = port.asked.findIndex((request) => typeof request.id === 'number' && !held(request));
    if (at < 0) quiet += 1;
    else {
      quiet = 0;
      const [request] = port.asked.splice(at, 1);
      const all = says?.(request!);
      const error = says !== undefined && all === undefined ? `there is no request ${request!.kind}` : wrong(request!);
      port.give(error === undefined ? { id: request!.id, ok: true, ...(all ?? { ...usual(request!), ...said[request!.kind] }) } : { id: request!.id, ok: false, error });
    }
    await settle();
  }
}
/** A new way to the service, as the main process hands it over. */
export function attach(): Port {
  const port = new Port();
  for (const listener of heard.get('message') ?? []) listener({ data: 'sccode:port', ports: [port] });
  return port;
}
export const opening = (id: string) => (request: Asked): boolean => request.kind === 'open' && request.session === id;

/** For the file that calls it: a page of its own for each test, with nothing kept and nothing imported yet. */
export function eachAlone(): void {
  /** A page's timers go with the page: none is left to run in the next one, or in none. */
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = setTimeout;
  const begin = Object.assign((...given: Parameters<typeof setTimeout>) => {
    const timer = later(...given);
    timers.add(timer);
    return timer;
  }, later);
  beforeEach(() => {
    vi.resetModules();
    heard.clear();
    kept.clear();
    // By either name: a draft left to be written down (`inputs.ts`) was found by a test that ran 400 ms later.
    vi.stubGlobal('setTimeout', begin);
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)),
      removeEventListener: (type: string, listener: (event: unknown) => void) => heard.get(type)?.delete(listener),
      setTimeout: begin,
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
    });
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
  });
  afterEach(() => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    vi.unstubAllGlobals();
  });
}
