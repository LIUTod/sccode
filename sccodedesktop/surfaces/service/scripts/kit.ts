/** What the fake model's scripts are given: each answers the requests it knows, and leaves the rest. */

import type { HostSetup } from '@sccode/session';

export type Connect = NonNullable<HostSetup['connect']>;
export type Ask = ReturnType<Connect>['model']['ask'];
export type Asked = Parameters<Ask>[0];
export type Outcome = Awaited<ReturnType<Ask>>;

export interface ScriptKit {
  readonly signal: AbortSignal;
  /** Tells what comes as it comes (`delta`). */
  readonly live: Parameters<Ask>[2];
  wait(ms: number): Promise<void>;
  /** Given, before a wait to ask again: how to end that wait now (the person pressed it). */
  readonly waiting?: Parameters<Ask>[3];
  /** What the person (or the program by itself) last said; what is told beside the work is not it (`fake.ts`). */
  readonly last: string;
  /** The model's answers so far since those words: which step of a script this is. */
  readonly step: number;
  /** What a service would report as spent. */
  cost(out: number, firstMs?: number): { readonly in: number; readonly out: number; readonly cacheRead: number; readonly ms: number; readonly firstMs?: number };
  /** An answer in words, streamed a few characters at a time. */
  say(text: string): Promise<Outcome>;
  /** A step: calls, with words before them if any. */
  call(calls: readonly { readonly tool: string; readonly args: unknown }[], words?: string): Outcome;
}

/** Answers a request it knows; undefined: not one of its. */
export type Script = (request: Asked, kit: ScriptKit) => Promise<Outcome> | undefined;
