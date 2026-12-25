/** What is left to spend: the services that say so, their own hosts only, the currency as given, asked once a minute. */

import { describe, expect, it } from 'vitest';

import { openBalances, STANDS_MS } from './balance.ts';

function world(answer: unknown) {
  const asked: { url: string; key: string | undefined }[] = [];
  const clock = { now: 1_000_000 };
  const said = { answer };
  const balances = openBalances(
    async (url, headers) => {
      asked.push({ url, key: headers['authorization'] });
      if (said.answer instanceof Error) throw said.answer;
      return said.answer;
    },
    () => clock.now,
  );
  const of = (baseUrl: string | undefined, key: string | undefined = 'sk-one', protocol = 'openai') => balances.of({ protocol, ...(baseUrl === undefined ? {} : { baseUrl }), ...(key === undefined ? {} : { key }) });
  return { of, asked, clock, said };
}
const infos = (...all: [currency: string, total: string][]) => ({ is_available: true, balance_infos: all.map(([currency, total_balance]) => ({ currency, total_balance, granted_balance: '0.00', topped_up_balance: total_balance })) });

describe('which service is asked', () => {
  it('each at its own path, whichever interface the connection speaks, with the connection’s key', async () => {
    const deep = world(infos(['CNY', '110.00']));
    expect(await deep.of('https://api.deepseek.com/anthropic', 'sk-one', 'anthropic')).toEqual({ money: [{ currency: 'CNY', amount: 110 }] });
    expect(deep.asked).toEqual([{ url: 'https://api.deepseek.com/user/balance', key: 'Bearer sk-one' }]);
    for (const origin of ['https://todapi.work', 'https://api.todapi.lol']) {
      const gateway = world({ remaining: 12.345, unit: 'USD', balance: 12.345 });
      expect((await gateway.of(`${origin}/v1`)).money).toEqual([{ currency: 'USD', amount: 12.345 }]);
      expect(gateway.asked.map((one) => one.url)).toEqual([`${origin}/v1/usage`]);
    }
  });

  it('nothing is sent to an address that only looks like one, to any other service, or without a key', async () => {
    const { of, asked } = world(infos(['CNY', '1.00']));
    for (const other of ['https://api.deepseek.com.evil.example/v1', 'https://api-deepseek.com/v1', 'https://www.todapi.work/v1', 'https://todapi.work.example/v1', 'https://api.deepseek.com:8443/v1', 'http://api.deepseek.com/v1', 'https://x.example/api.deepseek.com', 'not an address', undefined])
      expect(await of(other)).toEqual({ money: [] });
    expect(await of('https://api.deepseek.com', '')).toEqual({ money: [] });
    expect(await openBalances(async () => { throw new Error('asked'); }).of(undefined)).toEqual({ money: [] });
    expect(asked).toEqual([]);
  });
});

describe('the currency', () => {
  const deep = async (answer: unknown) => (await world(answer).of('https://api.deepseek.com')).money;
  const gateway = async (answer: unknown) => (await world(answer).of('https://todapi.work/v1')).money;

  it('is the one the service gives; two are both told, the empty one left out, whichever comes first', async () => {
    expect(await deep(infos(['USD', '3.20']))).toEqual([{ currency: 'USD', amount: 3.2 }]);
    expect(await deep(infos(['USD', '0.00'], ['CNY', '110.00']))).toEqual([{ currency: 'CNY', amount: 110 }]);
    expect(await deep(infos(['CNY', '110.00'], ['USD', '2.00']))).toEqual([{ currency: 'CNY', amount: 110 }, { currency: 'USD', amount: 2 }]);
    expect(await deep(infos(['CNY', '0.00'], ['USD', '0.00']))).toEqual([{ currency: 'CNY', amount: 0 }]);
    expect(await gateway({ remaining: 5, unit: 'cny' })).toEqual([{ currency: 'CNY', amount: 5 }]);
  });

  it('is never guessed, and neither is an amount', async () => {
    for (const answer of [null, 'busy', {}, { balance_infos: {} }, { balance_infos: [null, { total_balance: '3.00' }, { currency: 'CNY' }, { currency: 'CNY', total_balance: '' }, { currency: '¥', total_balance: '3' }, { currency: 'USD', total_balance: 'many' }] }]) expect(await deep(answer)).toEqual([]);
    for (const answer of [null, {}, { remaining: 5 }, { remaining: '5', unit: 'USD' }, { remaining: null, unit: 'USD' }, { unit: 'USD' }]) expect(await gateway(answer)).toEqual([]);
  });

  it('a key without a limit has no amount; an account that owes is told so', async () => {
    expect(await gateway({ mode: 'unrestricted', remaining: -1, unit: 'USD' })).toEqual([]);
    expect(await gateway({ remaining: -1, unit: 'USD', balance: -1 })).toEqual([{ currency: 'USD', amount: -1 }]);
    expect(await gateway({ remaining: 0, unit: 'USD' })).toEqual([{ currency: 'USD', amount: 0 }]);
  });
});

describe('how often', () => {
  it('once a minute for a key, however many want to know; another key is another account', async () => {
    const { of, asked, clock, said } = world({ remaining: 5, unit: 'USD' });
    expect(await Promise.all([of('https://todapi.work/v1'), of('https://todapi.work')])).toHaveLength(2);
    clock.now += 20_000;
    said.answer = { remaining: 4, unit: 'USD' };
    expect(await of('https://todapi.work/v1')).toEqual({ money: [{ currency: 'USD', amount: 5 }], stands: STANDS_MS - 20_000 });
    expect(asked).toHaveLength(1);
    await of('https://todapi.work/v1', 'sk-two');
    expect(asked).toHaveLength(2);
    clock.now += STANDS_MS - 20_000;
    expect((await of('https://todapi.work/v1')).money).toEqual([{ currency: 'USD', amount: 4 }]);
    expect(asked).toHaveLength(3);
  });

  it('one that does not answer is not known, says nothing of it, and is not asked again and again', async () => {
    const { of, asked, clock, said } = world(new Error('401 sk-one'));
    expect(await of('https://api.deepseek.com')).toEqual({ money: [] });
    expect(await of('https://api.deepseek.com')).toEqual({ money: [], stands: STANDS_MS });
    expect(asked).toHaveLength(1);
    said.answer = infos(['CNY', '1.50']);
    clock.now += STANDS_MS;
    expect((await of('https://api.deepseek.com')).money).toEqual([{ currency: 'CNY', amount: 1.5 }]);
  });
});
