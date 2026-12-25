/**
 * What is left to spend with a model service that says so: only the services listed here, each asked at its own host
 * and in its own way, with the connection's key. An address that merely looks like one of them is never sent the key.
 * Whatever is not understood, or not answered, is not known: no amount is guessed, and none is converted.
 */

import type { ModelSettings } from '@sccode/home/store';

import type { FetchJson } from './connecting.ts';
import { originAt } from './keys.ts';

/** An amount in the currency the service gave with it, by its code (`CNY`, `USD`). */
export interface Money {
  readonly currency: string;
  readonly amount: number;
}

const money = (currency: unknown, amount: unknown): Money | undefined => {
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  const number = typeof amount === 'number' ? amount : typeof amount === 'string' && amount.trim() !== '' ? Number(amount) : Number.NaN;
  return /^[A-Z]{3}$/.test(code) && Number.isFinite(number) ? { currency: code, amount: number } : undefined;
};

/** One account may hold two currencies, each told apart: those with something in them; the first when none has. */
function inEach(answer: unknown): readonly Money[] {
  const infos = (answer as { balance_infos?: unknown } | null)?.balance_infos;
  const all = (Array.isArray(infos) ? infos : []).flatMap((one: unknown) => {
    const { currency, total_balance: total } = (one ?? {}) as { currency?: unknown; total_balance?: unknown };
    return money(currency, total) ?? [];
  });
  const held = all.filter(({ amount }) => amount !== 0);
  return held.length > 0 ? held : all.slice(0, 1);
}

/** What the key may still spend. −1 with no account's balance beside it: there is no limit, so no amount. */
function remaining(answer: unknown): readonly Money[] {
  const { remaining: left, unit, balance } = (answer ?? {}) as { remaining?: unknown; unit?: unknown; balance?: unknown };
  if (typeof left !== 'number' || (left === -1 && balance === undefined)) return [];
  const one = money(unit, left);
  return one === undefined ? [] : [one];
}

interface Asked {
  readonly path: string;
  readonly read: (answer: unknown) => readonly Money[];
}
const SERVICES: Readonly<Record<string, Asked>> = {
  'https://api.deepseek.com': { path: '/user/balance', read: inEach },
  'https://todapi.work': { path: '/v1/usage', read: remaining },
  'https://api.todapi.lol': { path: '/v1/usage', read: remaining },
};

/** How long an answer stands before the service is asked again, and how long it may take. */
export const STANDS_MS = 60_000;
const WAIT_MS = 5000;

export interface Balance {
  /** Nothing in it: not known, or the service is not one that says. */
  readonly money: readonly Money[];
  /** It was asked before, perhaps ahead of what was spent since; the service is asked anew once this many ms are over. */
  readonly stands?: number;
}

export interface Balances {
  of(settings: Pick<ModelSettings, 'protocol' | 'baseUrl' | 'key'> | undefined): Promise<Balance>;
}

/** Asks for one account at most once a minute, whoever wants to know; sessions that share a key share the answer. */
export function openBalances(get: FetchJson, now: () => number = Date.now): Balances {
  const kept = new Map<string, { readonly at: number; readonly money: Promise<readonly Money[]> }>();
  return {
    async of(settings) {
      const origin = settings === undefined ? undefined : originAt(settings);
      const asked = origin === undefined || !Object.hasOwn(SERVICES, origin) ? undefined : SERVICES[origin];
      const key = settings?.key;
      if (origin === undefined || asked === undefined || key === undefined || key === '') return { money: [] };
      for (const [name, { at }] of kept) if (now() - at >= STANDS_MS || now() < at) kept.delete(name);
      const account = `${origin} ${key}`;
      const had = kept.get(account);
      if (had !== undefined) return { money: await had.money, stands: Math.max(0, had.at + STANDS_MS - now()) };
      const money = get(`${origin}${asked.path}`, { authorization: `Bearer ${key}`, accept: 'application/json' }, WAIT_MS).then(asked.read, () => []);
      kept.set(account, { at: now(), money });
      return { money: await money };
    },
  };
}
