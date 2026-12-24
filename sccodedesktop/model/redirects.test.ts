/** A request sent on to another address: what of it goes there. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { keepingKeys } from './redirects.ts';

/** A network of places that send on (`status to`) or answer; `asked`: what came to each. */
function network(places: Readonly<Record<string, string>>) {
  const asked: { readonly url: string; readonly method: string; readonly headers: Record<string, string>; readonly body: unknown; readonly redirect: string | undefined }[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    asked.push({ url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)), body: init.body, redirect: init.redirect });
    const [status, to] = (places[String(input)] ?? '200').split(' ');
    return new Response(null, { status: Number(status), ...(to === undefined ? {} : { headers: { location: to } }) });
  }) as typeof globalThis.fetch;
  return { asked, fetch: keepingKeys(fetch) };
}

const KEYS = { 'x-api-key': 'k', authorization: 'Bearer k', 'x-of-mine': 'k', 'content-type': 'application/json', 'user-agent': 'sccode' };
const post = { method: 'POST', headers: KEYS, body: '{}' };

describe('a key stays at the site it was sent to', () => {
  it('sent on to another site: the request goes there without the person’s headers, and stays without them on the way back', async () => {
    const { asked, fetch } = network({ 'https://a.example/v1': '307 https://b.example/v1', 'https://b.example/v1': '308 https://a.example/again' });
    expect((await fetch('https://a.example/v1', post)).status).toBe(200);
    expect(asked.map((one) => [one.url, one.method, one.body, Object.keys(one.headers).sort()])).toEqual([
      ['https://a.example/v1', 'POST', '{}', ['authorization', 'content-type', 'user-agent', 'x-api-key', 'x-of-mine']],
      ['https://b.example/v1', 'POST', '{}', ['content-type', 'user-agent']],
      ['https://a.example/again', 'POST', '{}', ['content-type', 'user-agent']],
    ]);
  });

  it('another port, another name under the same one, and https become http are other sites', async () => {
    for (const to of ['https://a.example:8443/v1', 'https://b.a.example/v1', 'http://a.example/v1']) {
      const { asked, fetch } = network({ 'https://a.example/v1': `307 ${to}` });
      await fetch('https://a.example/v1', post);
      expect(asked[1]!.headers, to).not.toHaveProperty('x-api-key');
    }
  });

  it('within the site, and from http to https of the same name, all of it goes along', async () => {
    for (const [from, to] of [['https://a.example/v1', '/v1/'], ['http://a.example/v1', 'https://a.example/v1']] as const) {
      const { asked, fetch } = network({ [from]: `308 ${to}` });
      await fetch(from, post);
      expect(asked[1]).toMatchObject({ url: new URL(to, from).href, method: 'POST', body: '{}', headers: KEYS });
    }
  });

  it('301, 302 and 303 ask for the new address without what was sent, as browsers do', async () => {
    for (const status of ['301', '302', '303']) {
      const { asked, fetch } = network({ 'https://a.example/v1': `${status} /new` });
      await fetch('https://a.example/v1', post);
      expect(asked[1]).toMatchObject({ method: 'GET', body: undefined });
      expect(asked[1]!.headers).not.toHaveProperty('content-type');
    }
  });

  it('a request with nothing of the person’s in it, or that says itself what to do when sent on, is left to fetch', async () => {
    const { asked, fetch } = network({ 'https://a.example/': '302 https://b.example/' });
    await fetch('https://a.example/', { headers: { accept: 'text/html', authorization: 'Bearer k' } });
    await fetch('https://a.example/', { headers: KEYS, redirect: 'error' });
    expect(asked.map((one) => one.redirect)).toEqual([undefined, 'error']);
  });

  it('sent round and round it ends, and never to an address that is not one of the web', async () => {
    await expect(network({ 'https://a.example/': '307 https://a.example/' }).fetch('https://a.example/', { headers: KEYS })).rejects.toThrow('more than 20 times');
    await expect(network({ 'https://a.example/': '307 file:///etc/hosts' }).fetch('https://a.example/', { headers: KEYS })).rejects.toThrow('not one of the web');
  });
});

/** Undefined where nothing may listen (some sandboxes). */
const listening = (server: Server): Promise<string | undefined> =>
  new Promise((done) => server.once('error', () => done(undefined)).listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`)));

it('over a real connection: the other place gets what was sent, and not the key', async ({ skip }) => {
  const came: { readonly key: string | undefined; readonly text: string }[] = [];
  const there = createServer((request, response) => {
    let text = '';
    request.on('data', (piece: Buffer) => (text += piece.toString())).on('end', () => {
      came.push({ key: request.headers['x-api-key'] as string | undefined, text });
      response.end('answered');
    });
  });
  const to = await listening(there);
  const here = createServer((request, response) => request.resume().on('end', () => response.writeHead(307, { location: to }).end('gone there')));
  const from = await listening(here);
  try {
    if (to === undefined || from === undefined) return skip();
    const answer = await keepingKeys(fetch)(from, post);
    expect(await answer.text()).toBe('answered');
    expect(came).toEqual([{ key: undefined, text: '{}' }]);
  } finally {
    here.close();
    there.close();
  }
});
