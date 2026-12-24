/** Signing in to an outside service: against a real one at an address of this computer, the browser played by a fetch. */

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { signIn, signOut, withGrant, type Grant, type SignInTrouble } from './oauth.ts';
import { serve, type ServeOptions } from './oauth-server.ts';

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});
const service = async (options: ServeOptions = {}) => {
  const one = await serve(options);
  closing.push(one.close);
  return one;
};
const page = { title: 'Signed in', done: 'Signed in. This page can be closed.', failed: 'Not signed in.' };
/** What the person's browser does: opens the address, follows it back. */
const browser = async (address: string): Promise<string> => (await fetch(address)).text();
/** What the service answers without a key. */
const asksOf = async (url: string): Promise<string> => (await fetch(url, { method: 'POST', body: '{}' })).headers.get('www-authenticate') ?? '';
const kindOf = (work: Promise<unknown>): Promise<string> => work.then(() => 'signed in', (error: SignInTrouble) => `${error.kind}: ${error.message}`);

describe('signing in to a service', () => {
  it('as the protocol has it: its server found, sccode registered, a code for this computer alone, a key for this service alone', async () => {
    const one = await service();
    let shown = '';
    const grant = await signIn({ url: one.url, asks: await asksOf(one.url), page, open: (address) => void browser(address).then((text) => (shown = text)) });
    expect(grant).toMatchObject({ url: one.url, issuer: one.base, tokenEndpoint: `${one.base}/token`, access: expect.stringMatching(/^access-/) as unknown, refresh: expect.stringMatching(/^refresh-/) as unknown });
    expect(Date.parse(grant.expires!)).toBeGreaterThan(Date.now() + 3_500_000);
    expect(one.seen.registered[0]).toMatchObject({ client_name: 'sccode', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] });
    const [asked] = one.seen.authorized;
    expect(asked).toMatchObject({ response_type: 'code', code_challenge_method: 'S256', resource: one.url, scope: 'read write offline_access' });
    expect(asked!['redirect_uri']).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(asked!['state']!.length).toBeGreaterThan(20);
    await new Promise((done) => setTimeout(done, 50));
    expect(shown).toContain('Signed in. This page can be closed.');
    // Nothing listens afterwards.
    await expect(fetch(asked!['redirect_uri']!)).rejects.toThrow();
  });

  it('one that says nothing of where: its own address is asked; a client with a secret keeps it', async () => {
    const one = await service({ metadata: false, secret: true });
    const grant = await signIn({ url: one.url, asks: await asksOf(one.url), page, open: (address) => void browser(address) });
    expect(grant).toMatchObject({ clientSecret: 'a secret & more', authMethod: 'client_secret_basic' });
    expect(one.seen.authorized[0]).not.toHaveProperty('scope');
  });

  it('a client the person has is used as it is; without one, a service that registers none says so', async () => {
    const one = await service({ register: false, clients: ['mine'] });
    expect(await kindOf(signIn({ url: one.url, page, open: () => undefined }))).toMatch(/^no-client: /);
    const grant = await signIn({ url: one.url, page, client: { clientId: 'mine', scope: 'read' }, open: (address) => void browser(address) });
    expect(grant.clientId).toBe('mine');
    expect(one.seen.authorized[0]!['scope']).toBe('read');
  });

  it('the person says no, stops, or never comes back', async () => {
    const no = await service({ deny: true });
    expect(await kindOf(signIn({ url: no.url, page, open: (address) => void browser(address) }))).toBe('denied: access_denied');
    const one = await service();
    const stop = new AbortController();
    expect(await kindOf(signIn({ url: one.url, page, open: () => stop.abort(), signal: stop.signal }))).toMatch(/^stopped: /);
    expect(await kindOf(signIn({ url: one.url, page, open: () => undefined, waitMs: 60 }))).toMatch(/^slow: /);
  });

  it('a way back with another state is not this sign-in\'s: refused, and the real one still counts', async () => {
    const one = await service();
    const grant = await signIn({
      url: one.url,
      page,
      open: (address) => {
        const back = new URL(new URL(address).searchParams.get('redirect_uri')!);
        void (async () => {
          back.search = '?code=stolen&state=guessed';
          expect((await fetch(back)).status).toBe(400);
          expect((await fetch(new URL('/other', back))).status).toBe(404);
          await browser(address);
        })();
      },
    });
    expect(grant.access).toMatch(/^access-/);
  });

  it('what does not hold together is not signed in to: no server there, one that names itself otherwise, one without S256, an address in the open', async () => {
    const plain = createServer((_request, response) => response.writeHead(404).end());
    await new Promise<void>((done) => plain.listen(0, '127.0.0.1', done));
    closing.push(() => plain.close());
    expect(await kindOf(signIn({ url: `http://127.0.0.1:${String((plain.address() as AddressInfo).port)}/mcp`, page, open: () => undefined }))).toMatch(/^no-sign-in: /);
    const other = await service({ issuer: 'https://elsewhere.example' });
    expect(await kindOf(signIn({ url: other.url, page, open: () => undefined }))).toMatch(/^no-sign-in: .*elsewhere\.example/);
    const old = await service({ challenge: ['plain'] });
    expect(await kindOf(signIn({ url: old.url, page, open: () => undefined }))).toMatch(/^no-sign-in: .*S256/);
    expect(await kindOf(signIn({ url: 'http://docs.example/mcp', page, open: () => undefined }))).toMatch(/^no-sign-in: .*https/);
  });
});

describe('the keys of one signed in to', () => {
  const signedIn = async (options: ServeOptions = {}) => {
    const one = await service(options);
    let grant: Grant | undefined = await signIn({ url: one.url, page, open: (address) => void browser(address) });
    const written: (Grant | undefined)[] = [];
    const keeping = { read: () => grant, write: (next: Grant | undefined) => (written.push(next), void (grant = next)) };
    return { one, keeping, written, now: () => grant };
  };

  it('is the one kept while it is good; about to end, a new one is brought first, once for all who ask', async () => {
    const good = await signedIn();
    expect(await withGrant(good.keeping).token()).toBe(good.now()!.access);
    expect(good.written).toEqual([]);

    const ending = await signedIn({ expiresIn: 30 });
    const before = ending.now()!;
    const [first, second] = await Promise.all([withGrant(ending.keeping).token(), withGrant(ending.keeping).token()]);
    expect(first).not.toBe(before.access);
    expect(second).toBe(first);
    expect(ending.one.seen.tokens.filter((asked) => asked['grant_type'] === 'refresh_token')).toHaveLength(1);
    expect(ending.now()).toMatchObject({ access: first, clientId: before.clientId, at: before.at });
    expect(ending.now()!.refresh).not.toBe(before.refresh);
  });

  it('refused by the service, a new one is brought; when none can be, the sign-in is over', async () => {
    const { one, keeping, now, written } = await signedIn();
    const old = now()!.access;
    one.expire();
    expect(await withGrant(keeping).token(true)).not.toBe(old);
    one.forget();
    expect(await withGrant(keeping).token(true)).toBeUndefined();
    expect(written.at(-1)).toBeUndefined();
    expect(await withGrant(keeping).token()).toBeUndefined();
  });

  it('the network gone is not the sign-in gone', async () => {
    const { one, keeping, now } = await signedIn({ expiresIn: 1 });
    await one.close();
    expect(await withGrant(keeping).token()).toBe(now()!.access);
    expect(now()).toBeDefined();
  });

  it('told to come back later, the sign-in stays; told that it is no longer good, it is over', async () => {
    const grant: Grant = { url: 'https://far.example/mcp', issuer: 'https://far.example', tokenEndpoint: 'https://far.example/token', clientId: 'c', access: 'old', refresh: 'again', expires: new Date(Date.now() - 1000).toISOString(), at: new Date().toISOString() };
    for (const [status, stays] of [[429, true], [408, true], [503, true], [400, false], [401, false]] as const) {
      let kept: Grant | undefined = grant;
      const auth = withGrant({ read: () => kept, write: (next) => void (kept = next) }, (async () => new Response('{"error":"no"}', { status })) as unknown as typeof fetch);
      expect(await auth.token()).toBe(stays ? 'old' : undefined);
      expect(kept).toEqual(stays ? grant : undefined);
    }
  });

  it('signed out, or signed in anew, while a new one is on its way: that stands', async () => {
    const grant: Grant = { url: 'https://far.example/mcp', issuer: 'https://far.example', tokenEndpoint: 'https://far.example/token', clientId: 'c', access: 'old', refresh: 'again', expires: new Date(Date.now() - 1000).toISOString(), at: new Date().toISOString() };
    const anew: Grant = { ...grant, access: 'anew', refresh: 'anew-again', expires: new Date(Date.now() + 3_600_000).toISOString() };
    for (const meanwhile of [undefined, anew]) {
      let kept: Grant | undefined = grant;
      let answer: (response: Response) => void = () => undefined;
      const auth = withGrant({ read: () => kept, write: (next) => void (kept = next) }, (() => new Promise<Response>((done) => (answer = done))) as unknown as typeof fetch);
      const token = auth.token();
      await new Promise((done) => setTimeout(done, 10));
      kept = meanwhile;
      answer(new Response('{"access_token":"brought","refresh_token":"brought-again","token_type":"Bearer","expires_in":3600}', { status: 200, headers: { 'content-type': 'application/json' } }));
      expect(await token).toBe(meanwhile?.access);
      expect(kept).toEqual(meanwhile);
    }
  });

  it('signed out: the service is told', async () => {
    const { one, now } = await signedIn();
    const { access, refresh } = now()!;
    await signOut(now()!);
    expect(one.seen.revoked).toEqual([refresh, access]);
  });
});
