/** Which network an update comes over: the browser's, and Node's where the browser does not trust the certificate. */
import { describe, expect, it } from 'vitest';

import type { Fetch } from './fetching.ts';
import { eitherNetwork } from './network.ts';

const init = { headers: { Range: 'bytes=5-' }, signal: new AbortController().signal };
const failing = (words: string): Fetch => async () => Promise.reject(new Error(words));

describe('the network of an update', () => {
  it('is the browser’s; Node’s, made ready once, when the browser does not know who signed the certificate', async () => {
    let made = 0;
    const seen: unknown[] = [];
    const node = async (): Promise<Fetch> => ((made += 1), async (...asked) => (seen.push(asked), new Response('by node')));
    const well = eitherNetwork(async () => new Response('by the browser'), node);
    expect(await (await well('https://far.example/a', init)).text()).toBe('by the browser');
    expect(made).toBe(0);
    const either = eitherNetwork(failing('net::ERR_CERT_AUTHORITY_INVALID'), node);
    expect(await (await either('https://far.example/a', init)).text()).toBe('by node');
    expect(await (await either('https://far.example/b', init)).text()).toBe('by node');
    expect(made).toBe(1);
    expect(seen).toEqual([['https://far.example/a', init], ['https://far.example/b', init]]);
  });

  it('is not Node’s for any other trouble: an expired certificate, a name that is not theirs, no network', async () => {
    const never = async (): Promise<Fetch> => Promise.reject(new Error('asked'));
    for (const words of ['net::ERR_CERT_DATE_INVALID', 'net::ERR_CERT_COMMON_NAME_INVALID', 'net::ERR_INTERNET_DISCONNECTED']) await expect(eitherNetwork(failing(words), never)('https://far.example', init)).rejects.toThrow(words);
  });
});
