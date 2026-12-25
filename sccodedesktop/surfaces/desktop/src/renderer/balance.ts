/**
 * What is left to spend with the model service in use, where the service says so (`session/balance.ts`): asked for when
 * a session is opened, when its model changes and when it stops working, and only while it is shown; and with every
 * service that says so, for the usage window. Never asked for at rest. Another connection, or the same with another key
 * or address, starts with nothing known.
 */

import { useEffect, useMemo } from 'react';

import type { Money, SettingsView } from '@sccode/session/protocol';

import { live } from './live.ts';
import { actions, useStore } from './store.ts';

/** `at`: when it was last answered. */
const known = live<{ readonly of: Readonly<Record<string, readonly Money[]>>; readonly at: Readonly<Record<string, string>> }>({ of: {}, at: {} });
const NONE: readonly Money[] = [];

/** The account a connection spends from, as far as a face can tell: never one connection's amount under another. */
function accountOf(settings: SettingsView | undefined, name: string): string | undefined {
  const one = settings?.models[name];
  return one?.hasKey === true ? [name, one.protocol, one.baseUrl ?? '', one.keyMask ?? ''].join('\n') : undefined;
}

const keep = (account: string, money: readonly Money[]): void => known.set(({ of, at }) => ({ of: { ...of, [account]: money }, at: { ...at, [account]: new Date().toISOString() } }));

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
      keep(account, money);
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

export interface AccountLeft {
  /** The connection it was asked by: the first of those that share the account. */
  readonly name: string;
  readonly money: readonly Money[];
  readonly at: string;
}
/** With each account whose service says so: asked for when the window that shows them opens, and when `moved` changes. */
export function useBalances(moved: unknown): readonly AccountLeft[] {
  const settings = useStore((state) => state.settings);
  const accounts = useMemo(() => {
    const names = new Map<string, string>();
    for (const [name, one] of Object.entries(settings?.models ?? {})) {
      const shared = [one.protocol, one.baseUrl ?? '', one.keyMask ?? ''].join('\n');
      if (one.hasKey && !names.has(shared)) names.set(shared, name);
    }
    return [...names.values()].map((name) => ({ name, account: accountOf(settings, name)! }));
  }, [settings]);
  useEffect(() => {
    let over = false;
    for (const { name, account } of accounts) void actions.ask({ kind: 'balance', name }).then((answer) => !over && 'balance' in answer && keep(account, answer.balance.money));
    return () => {
      over = true;
    };
  }, [accounts, moved]);
  const { of, at } = known.use((now) => now);
  return accounts.flatMap(({ name, account }) => ((of[account]?.length ?? 0) > 0 ? [{ name, money: of[account]!, at: at[account]! }] : []));
}
