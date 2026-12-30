/** Pages of a project on a server read as text: asked there, by any name for it; the rest as ever. */

import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { fetchThere } from './fetching.ts';
import type { NotThrough, Place, Ports } from './ports.ts';

/** A web service with no port at all: what is joined to it is its connection. */
function site() {
  const heard: string[] = [];
  const server = createServer((request, response) => {
    heard.push(`${request.method ?? ''} ${request.headers.host ?? ''}${request.url ?? ''} ${request.headers['user-agent'] ?? ''}`);
    if (request.url === '/moved') return void response.writeHead(302, { location: '/there' }).end();
    if (request.url === '/away') return void response.writeHead(302, { location: 'https://docs.example/a' }).end();
    if (request.url === '/round') return void response.writeHead(302, { location: '/round' }).end();
    if (request.url === '/none') return void response.writeHead(204).end();
    response.writeHead(request.url === '/there' ? 200 : 404, { 'content-type': 'text/plain', 'set-cookie': ['a=1', 'b=2'] }).end(`at ${request.url ?? ''}`);
  });
  const joined: string[] = [];
  let why: NotThrough | undefined;
  const ports: Ports = {
    join({ host, port }: Place, socket: Duplex) {
      joined.push(`${host}:${String(port)}`);
      if (why === undefined) server.emit('connection', socket);
      else socket.destroy();
    },
    failed: () => undefined,
    whyNot: async () => why,
  };
  const elsewhere: string[] = [];
  const get = fetchThere({ server: 'web-1', ports, names: () => ['web-1'], otherwise: async (url) => (elsewhere.push(String(url)), new Response('from here')) });
  return { get, heard, joined, elsewhere, fails: (its: NotThrough) => void (why = its) };
}

describe('a page there', () => {
  it('is asked there, by the name it was asked for, and answered as fetch does', async () => {
    const { get, heard, joined, elsewhere } = site();
    const answer = await get('http://localhost:3000/there', { headers: { 'user-agent': 'me' } });
    expect([answer.status, answer.url, answer.headers.get('content-type'), await answer.text()]).toEqual([200, 'http://localhost:3000/there', 'text/plain', 'at /there']);
    expect((await get('http://shop.localhost:3000/a')).status).toBe(404);
    expect((await get('http://web-1/none')).status).toBe(204);
    expect(joined).toEqual(['localhost:3000', 'localhost:3000', 'localhost:80']);
    expect(heard).toEqual(['GET localhost:3000/there me', 'GET shop.localhost:3000/a ', 'GET web-1/none ']);
    expect(elsewhere).toEqual([]);
  });

  it('leads on, there or away; one that leads nowhere ends', async () => {
    const { get, elsewhere, joined } = site();
    const moved = await get('http://127.0.0.1:8080/moved');
    expect([moved.url, await moved.text()]).toEqual(['http://127.0.0.1:8080/there', 'at /there']);
    expect(await (await get('http://localhost/away')).text()).toBe('from here');
    expect(elsewhere).toEqual(['https://docs.example/a']);
    joined.length = 0;
    await expect(get('http://localhost/round')).rejects.toMatchObject({ cause: { message: 'it leads on without end' } });
    expect(joined).toHaveLength(21);
    expect(await (await get('https://example.com/')).text()).toBe('from here');
  });

  it('that is not reached: why, and a stopped one ends', async () => {
    const { get, fails } = site();
    fails({ why: 'refused' });
    await expect(get('http://localhost:3000/')).rejects.toMatchObject({ cause: { message: 'nothing takes connections at localhost:3000 on web-1' } });
    fails({ why: 'gone', said: 'it does not answer' });
    await expect(get('http://localhost:3000/')).rejects.toMatchObject({ cause: { message: 'web-1 is not reached: it does not answer' } });
    const stop = new AbortController();
    stop.abort();
    await expect(get('http://localhost:3000/', { signal: stop.signal })).rejects.toThrow();
  });
});
