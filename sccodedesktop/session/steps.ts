/**
 * One step under the person's hand while its turn goes on: stopped alone, or, for a command, moved to the background.
 * Every hand a call reaches is run through here with a stop of its own, set off with the turn's; what the person did
 * is said in the call's result, so the model knows it was not the command that ended.
 *
 * What the person says meanwhile is heard before the next question, and that waits for the step. A step that only waits,
 * for commands and members, is let go of soon after: they go on, each call comes back with how far it is, and the end
 * of each is told as of any that was not waited for. Any other call is waited for whole: a file is never half written.
 * What the person has read now is not waited with: the same, at once.
 */

import type { LetGo } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

/** What a stopped step's result ends with. A fact: who stopped it, and that the turn was not stopped. */
export const STEP_STOPPED = '(The person stopped this step; the turn goes on.)';

export interface Steps {
  /** Ends one running call alone. False when nothing runs under that name. */
  stop(call: string): boolean;
  /** How many calls run now, those a script made too. */
  readonly running: number;
  /** Moves the command one running call is waiting for to the background. False when it runs none. */
  background(call: string): boolean;
}

export interface StepKeeper extends Steps {
  /** The hand as its calls are made: each can be stopped by itself. `inside`: made by a script, which waits for it itself. */
  under(hand: Hand, inside?: boolean): Hand;
  /** The person said something for the next question. */
  spoke(): void;
  /** They have it read now. Gives whether a step is let go of for it; false when something in it is waited for whole, or when none runs. */
  now(): boolean;
  /** They took it back, and nothing else waits. */
  unsaid(): void;
  /** The next question has what was said. */
  heard(): void;
}

/**
 * How long a step goes on once the person has said something: what is about to end does, with its result, and most
 * commands take less. One let go of is told of again when it ends, by a turn of its own if none runs then.
 */
const LET_GO_MS = 5_000;
/** How often a step that something else holds is looked at again while words wait for it. */
const LOOK_MS = 1_000;

/**
 * `move`: moves a call's command to the background, when it runs one (the shell's). `letGo`: what a call waits for, when
 * it only waits. `ms`: how long a step goes on once the person has spoken.
 */
export function openSteps(move: (call: string) => boolean, letGo: (call: string) => LetGo | undefined, ms = LET_GO_MS): StepKeeper {
  /** Calls running now, by id, each with how to end it. */
  const running = new Map<string, () => void>();
  /** Those of them the step at work waits for: not those a script made. */
  const awaited = new Set<string>();
  /** When the person spoke, until that is heard. */
  let spoke: number | undefined;
  let soon = false;
  /** The first call let go of for it: what the same answer has after that was to come after its end. */
  let left: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Gives whether the step at work is let go of. */
  const look = (): boolean => {
    clearTimeout(timer);
    if (spoke === undefined || awaited.size === 0) return false;
    const waits = [...awaited].flatMap((call) => letGo(call) ?? []);
    // Held by something else as well: letting go of the others would not end it.
    const wait = waits.length < awaited.size ? LOOK_MS : soon ? 0 : Math.max(spoke, ...waits.map((one) => one.began)) + ms - performance.now();
    if (wait > 0) {
      timer = setTimeout(look, Math.ceil(wait));
      return false;
    }
    [left] = awaited;
    for (const one of waits) one.go();
    return true;
  };
  return {
    spoke() {
      spoke ??= performance.now();
      look();
    },
    now() {
      spoke ??= performance.now();
      soon = true;
      return look();
    },
    unsaid() {
      clearTimeout(timer);
      // What was let go of for it goes on, and what was to come after that still does not begin.
      [spoke, soon] = [undefined, false];
    },
    heard() {
      clearTimeout(timer);
      [spoke, soon, left] = [undefined, false, undefined];
    },
    under: (hand, inside = false) => ({
      ...hand,
      async run(args, ctx): Promise<HandResult> {
        if (!inside && left !== undefined) return { ok: false, text: `Not run: it was to come after ${left}, which goes on in the background.` };
        const own = new AbortController();
        let byPerson = false;
        const withTurn = (): void => own.abort();
        if (ctx.signal.aborted) own.abort();
        else ctx.signal.addEventListener('abort', withTurn, { once: true });
        running.set(ctx.call, () => {
          byPerson = true;
          own.abort();
        });
        if (!inside) awaited.add(ctx.call);
        look();
        /** Stopped while its decision was being made sure of: it has not begun, and does not. */
        const notBegun = new Error('stopped');
        const gate: HandContext['gate'] = async (decision) => {
          await ctx.gate(decision);
          if (decision.allow && own.signal.aborted) throw notBegun;
        };
        try {
          const result = await hand.run(args, { ...ctx, gate, signal: own.signal }).catch((error: unknown): HandResult => {
            if (error === notBegun) return { ok: false, text: 'Not run: stopped.' };
            throw error;
          });
          // Stopped with its turn after all, or not by the person: the result stands as it is.
          if (!byPerson || ctx.signal.aborted) return result;
          const told = result.text === undefined || result.text === '' ? STEP_STOPPED : `${result.text}\n${STEP_STOPPED}`;
          return { ...result, ok: false, stopped: 'person', ...(result.parts === undefined ? { text: told } : { parts: [...result.parts, { type: 'text', text: STEP_STOPPED }] }) };
        } finally {
          running.delete(ctx.call);
          awaited.delete(ctx.call);
          look();
          ctx.signal.removeEventListener('abort', withTurn);
        }
      },
    }),
    stop(call) {
      const end = running.get(call);
      end?.();
      return end !== undefined;
    },
    background: (call) => running.has(call) && move(call),
    get running() {
      return running.size;
    },
  };
}
