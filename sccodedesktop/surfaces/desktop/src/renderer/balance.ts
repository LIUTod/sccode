/**
 * What is left to spend with the model service in use, where the service says so (`session/balance.ts`): asked for when
 * a session is opened, when its model changes and when it stops working, and only while it is shown. Never asked for
 * at rest. Another connection, or the same with another key or address, starts with nothing known.
 */

import { useEffect } from 'react';

import type { Money, SettingsView } from '@sccode/session/protocol';

import { live } from './live.ts';
import { actions, useStore } from './store.ts';

const known = live<{ readonly of: Readonly<Record<string, readonly Money[]>> }>({ of: {} });
const NONE: readonly Money[] = [];

/** The account a connection spends from, as far as a face can tell: never one connection's amount under another. */
function accountOf(settings: SettingsView | undefined, name: string): string | undefined {
  const one = settings?.models[name];
  return one?.hasKey === true ? [name, one.protocol, one.baseUrl ?? '', one.keyMask ?? ''].join('\n') : undefined;
}

export function useBalance(session: string, name: string, shown: boolean, working: boolean): readonly Money[] {
  const account = useStore((state) => accountOf(state.settings, name));
  const wanted = shown && !working && account !== undefined;
  useEffect(() => {
    if (!wanted) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (again: boolean): Promise<void> => {
      const answer = await actions.ask({ kind: 'balance', name });
      if (over) return;
      const { money, stands } = 'balance' in answer ? answer.balance : { money: NONE };
      known.set(({ of }) => ({ of: { ...of, [account]: money } }));
      // From before what was spent last: once more when the service is asked anew, and then no more.
      if (again && stands !== undefined && money.length > 0) timer = setTimeout(() => void ask(false), stands + 50);
    };
    void ask(true);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [session, name, account, wanted]);
  return known.use(({ of }) => (shown && account !== undefined ? (of[account] ?? NONE) : NONE));
}
