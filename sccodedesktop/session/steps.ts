/**
 * One step under the person's hand while its turn goes on: stopped alone, or, for a command, moved to the background.
 * Every hand a call reaches is run through here with a stop of its own, set off with the turn's; what the person did
 * is said in the call's result, so the model knows it was not the command that ended.
 */

import type { Hand, HandResult } from '@sccode/kernel';

/** What a stopped step's result ends with. A fact: who stopped it, and that the turn was not stopped. */
export const STEP_STOPPED = '(The person stopped this step; the turn goes on.)';

export interface Steps {
  /** Ends one running call alone. False when nothing runs under that name. */
  stop(call: string): boolean;
  /** Moves the command one running call is waiting for to the background. False when it runs none. */
  background(call: string): boolean;
}

export interface StepKeeper extends Steps {
  /** The hand as its calls are made: each can be stopped by itself. */
  under(hand: Hand): Hand;
}

/** `move`: moves a call's command to the background, when it runs one (the shell's). */
export function openSteps(move: (call: string) => boolean): StepKeeper {
  /** Calls running now, by id, each with how to end it. */
  const running = new Map<string, () => void>();
  return {
    under: (hand) => ({
      ...hand,
      async run(args, ctx): Promise<HandResult> {
        const own = new AbortController();
        let byPerson = false;
        const withTurn = (): void => own.abort();
        if (ctx.signal.aborted) own.abort();
        else ctx.signal.addEventListener('abort', withTurn, { once: true });
        running.set(ctx.call, () => {
          byPerson = true;
          own.abort();
        });
        try {
          const result = await hand.run(args, { ...ctx, signal: own.signal });
          // Stopped with its turn after all, or not by the person: the result stands as it is.
          if (!byPerson || ctx.signal.aborted) return result;
          const told = result.text === undefined || result.text === '' ? STEP_STOPPED : `${result.text}\n${STEP_STOPPED}`;
          return { ...result, ok: false, stopped: 'person', ...(result.parts === undefined ? { text: told } : { parts: [...result.parts, { type: 'text', text: STEP_STOPPED }] }) };
        } finally {
          running.delete(ctx.call);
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
  };
}
