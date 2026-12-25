/** The host's part of one area: what is left to spend with the service a connection leads to (`session/balance.ts`). */

import { homeModels } from '@sccode/home/store';

import { openBalances, type Balance } from '../balance.ts';
import { fetchJson } from '../connecting.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  /** What is left with a connection's service, by the connection's name in the settings; nothing when it does not say. */
  { readonly kind: 'balance'; readonly name: string };
export type Answers = { readonly balance: Balance };
export type Notices = never;

export function balance({ home, setup, now }: HostParts): HostArea<Requests, Answers> {
  const balances = openBalances(setup.fetchJson ?? fetchJson, () => now().getTime());
  return {
    kinds: ['balance'],
    async handle({ name }) {
      const { models } = homeModels(home);
      return { balance: await balances.of(Object.hasOwn(models, name) ? models[name] : undefined) };
    },
  };
}
