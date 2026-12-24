/**
 * A made-up model and made-up hands, recording into an in-memory record that is rebuilt before every question, as the
 * session will do. For the kernel's tests.
 */

import { readLines, rebuild, writeLine, type Fact, type Message } from '@sccode/home/format';

import type { Answer, Failure, Hand, Interjection, Request, World } from './types.ts';

export type Script = (request: Request, signal: AbortSignal) => Answer | Failure | Promise<Answer | Failure>;

export interface Fake {
  readonly world: World;
  readonly facts: Fact[];
  readonly requests: Request[];
  readonly rooms: string[];
  /** What the rebuild found wrong, each time the model was asked. A sound kernel leaves none. */
  readonly problems: string[];
  stop(): void;
  say(text: string): void;
  /** News from the program, as a background job's end. */
  tell(text: string): void;
  spent(): void;
}

export function fake(script: Script[], hands: Hand[] = [], library: Hand[] = []): Fake {
  let clock = Date.UTC(2026, 11, 16, 7, 30, 0);
  const facts: Fact[] = [{ kind: 'session', at: new Date(clock).toISOString(), format: 1, id: 's', project: '/p', app: 'test', parent: null, from: null }];
  const requests: Request[] = [];
  const rooms: string[] = [];
  const problems: string[] = [];
  const controller = new AbortController();
  let words: Interjection[] = [];
  let purse = true;
  const world: World = {
    model: {
      async ask(request, signal) {
        requests.push(request);
        const next = script.shift();
        if (next === undefined) throw new Error('the script ran out');
        return next(request, signal);
      },
    },
    hands: { offered: () => hands, find: (name) => library.find((hand) => hand.name === name) },
    context() {
      const context = rebuild(readLines(facts.map(writeLine).join('')));
      problems.push(...context.problems);
      return { system: context.system, tools: context.tools, messages: context.messages };
    },
    async makeRoom(why) {
      rooms.push(why);
    },
    record: (fact) => facts.push(fact),
    live: () => {},
    person: {
      signal: controller.signal,
      interjections: () => {
        const taken = words;
        words = [];
        return taken;
      },
      canSpend: () => purse,
    },
    now: () => new Date((clock += 1000)),
  };
  return {
    world,
    facts,
    requests,
    rooms,
    problems,
    stop: () => controller.abort(),
    say: (text) => words.push({ text, typedAt: new Date(clock).toISOString() }),
    tell: (text) => words.push({ who: 'app', text }),
    spent: () => {
      purse = false;
    },
  };
}

export const answer = (text: string, calls: Answer['calls'] = [], finish?: Answer['finish']): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: finish ?? (calls.length > 0 ? 'calls' : 'end') });

export const hand = (name: string, run: Hand['run'], concurrent = false): Hand => ({ name, description: name, parameters: { type: 'object' }, concurrent, run });

/** Every assistant call is answered by its result before anything else is said: what a model service accepts. */
export function sendable(messages: readonly Message[]): boolean {
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;
    if (message.role !== 'assistant' || message.calls.length === 0) continue;
    const results = messages.slice(i + 1, i + 1 + message.calls.length);
    if (results.length !== message.calls.length || results.some((result, k) => result.role !== 'tool' || result.call !== message.calls[k]?.id)) return false;
  }
  return true;
}

