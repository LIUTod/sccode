/** A service with several addresses, one of them given up before it could answer: it is asked again with more time for each. */

import * as net from 'node:net';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { patient } from './reaching.ts';

const usual = net.getDefaultAutoSelectFamilyAttemptTimeout();
beforeEach(() => net.setDefaultAutoSelectFamilyAttemptTimeout(250));
afterEach(() => net.setDefaultAutoSelectFamilyAttemptTimeout(usual));

const failed = (cause: Error): Error => new TypeError('fetch failed', { cause });
const system = (code: string, at: string): Error => Object.assign(new Error(`connect ${code} ${at}`), { code });
/** As Node says it when every address was tried: the one left too soon, and one nothing leads to. */
const left = (): Error => failed(Object.assign(new AggregateError([system('ETIMEDOUT', '1.1.1.1:443'), system('ENETUNREACH', '2001:db8::1:443')]), { code: 'ETIMEDOUT' }));
/** And when the last one stayed silent for as long as a connection may take. */
const silent = (at = '1.1.1.1:443, 2001:db8::1:443'): Error => failed(Object.assign(new Error(`Connect Timeout Error (attempted addresses: ${at}, timeout: 10000ms)`), { code: 'UND_ERR_CONNECT_TIMEOUT' }));

/** How long each address had at every request; `far`: reached only with more than Node gives. */
function network(fails: () => Error, far: boolean) {
  const given: number[] = [];
  const fetch = patient((async () => {
    const its = net.getDefaultAutoSelectFamilyAttemptTimeout();
    given.push(its);
    await Promise.resolve();
    if (!far || its < 1000) throw fails();
    return new Response('ok');
  }) as typeof globalThis.fetch);
  return { given, ask: () => fetch('https://two.example/v1', { method: 'POST', body: '{}' }) };
}

it.each([['nothing leads to the other', left], ['the other stays silent', silent]])('asked once more at once, and reached; the next request as well: %s', async (_, fails) => {
  const { given, ask } = network(() => fails(), true);
  expect(await (await ask()).text()).toBe('ok');
  expect(await (await ask()).text()).toBe('ok');
  expect(given).toEqual([250, 2500, 2500]);
});

it('several asked at once, as by members: each is asked once more, and the time stays for those that come after', async () => {
  const { given, ask } = network(left, true);
  expect(await Promise.all([ask(), ask(), ask(), ask()].map(async (one) => (await one).status))).toEqual([200, 200, 200, 200]);
  expect(given).toEqual([250, 250, 250, 250, 2500, 2500, 2500, 2500]);
  await ask();
  expect(given.at(-1)).toBe(2500);
});

it('not reached with more time either: that was not it, and the next request begins as before', async () => {
  const { given, ask } = network(left, false);
  await expect(ask()).rejects.toThrow('fetch failed');
  await expect(ask()).rejects.toThrow('fetch failed');
  expect(given).toEqual([250, 2500, 250, 2500]);
  expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(250);
});

it.each([
  ['one address alone', () => silent('1.1.1.1:443')],
  ['refused by every one', () => failed(Object.assign(new AggregateError([system('ECONNREFUSED', '1.1.1.1:443'), system('ECONNREFUSED', '2001:db8::1:443')]), { code: 'ECONNREFUSED' }))],
  ['no such name', () => failed(system('ENOTFOUND', 'two.example'))],
  ['broken off later', () => failed(system('ECONNRESET', '1.1.1.1:443'))],
])('any other failure stays as it is: %s', async (_, fails) => {
  const { given, ask } = network(fails, true);
  await expect(ask()).rejects.toThrow('fetch failed');
  expect(given).toEqual([250]);
  expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(250);
});
