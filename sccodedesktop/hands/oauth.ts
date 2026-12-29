/**
 * Signing in to an outside service at an address (MCP's authorization, which is OAuth 2.1): where its keys come from
 * is found from the service itself, sccode registers as a client there when the person has none of their own, the
 * person says yes in their browser, and the code comes back to an address only this computer has (127.0.0.1, a port
 * open for this alone), good only together with a secret that never left it (PKCE). The key is for that service only
 * (`resource`), and is brought anew when it ends. No dependency.
 *
 * Where the keys are kept is the caller's (`Keeping`): nothing the agent runs may read it.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { SignIn } from '@sccode/home/store';

import type { Auth } from './mcp-wire.ts';

export type SignInKind =
  /** It offers no sign-in that can be used; the words say what is missing. */
  | 'no-sign-in'
  /** It registers no client by itself: the person needs one of their own. */
  | 'no-client'
  /** The person, or the service, said no; the words are the service's. */
  | 'denied'
  | 'unreachable'
  /** The person did not come back in time. */
  | 'slow'
  | 'stopped'
  | 'failed';

export class SignInTrouble extends Error {
  readonly kind: SignInKind;
  constructor(kind: SignInKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** What a sign-in gave, as it is kept (`home/store/signins.ts`). */
export type Grant = SignIn;

export interface SignInSetup {
  readonly url: string;
  /**
   * Where to sign in, when that is known and not looked for at the service. `also`: what its page is asked besides;
   * `back`: the path its page leads back to. The name the client goes by may come with the way back.
   */
  readonly place?: { readonly issuer: string; readonly authorize: string; readonly token: string; readonly revoke?: string; readonly scope?: string; readonly also?: Readonly<Record<string, string>>; readonly back?: string };
  /** What the service said when it asked for one (`WWW-Authenticate`). */
  readonly asks?: string;
  /** The person's own client there, and what to ask for. */
  readonly client?: { readonly clientId?: string; readonly clientSecret?: string; readonly scope?: string };
  /** Opens the service's page in the person's browser. */
  readonly open: (address: string) => void;
  /** What the browser shows when it comes back. */
  readonly page: { readonly title: string; readonly done: string; readonly failed: string };
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
  /** How long the person may take. */
  readonly waitMs?: number;
}

const WAIT_MS = 10 * 60_000;
const ASK_MS = 20_000;
/** A key this close to its end is brought anew before it is used. */
const EARLY_MS = 60_000;

type Raw = Readonly<Record<string, unknown>>;
const text = (raw: Raw, name: string): string | undefined => (typeof raw[name] === 'string' && raw[name] !== '' ? raw[name] : undefined);
const texts = (raw: Raw, name: string): readonly string[] | undefined => (Array.isArray(raw[name]) ? raw[name].filter((one): one is string => typeof one === 'string') : undefined);

/** Keys and codes go only where no one between can read them: over https, or to this computer. */
function safe(address: string, what: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new SignInTrouble('no-sign-in', `${what} is not an address: ${address}`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new SignInTrouble('no-sign-in', `${what} is not https: ${address}`);
  return address;
}

/** One parameter of `WWW-Authenticate: Bearer …`. */
const parameter = (asks: string | undefined, name: string): string | undefined => {
  const found = new RegExp(`(?:^|[\\s,])${name}=(?:"([^"]*)"|([^\\s,]+))`, 'i').exec(asks ?? '');
  return found?.[1] ?? found?.[2];
};

const cause = (error: unknown): string => {
  const inner = (error as { cause?: { message?: string; code?: string } }).cause;
  return (inner?.message !== undefined && inner.message !== '' ? inner.message : inner?.code) ?? (error as Error).message;
};

/** A document at the first of these addresses that has one; undefined when none does. */
async function document(addresses: readonly string[], ask: typeof fetch, signal: AbortSignal | undefined): Promise<Raw | undefined> {
  for (const address of addresses) {
    let response: Response;
    try {
      const limit = AbortSignal.timeout(ASK_MS);
      response = await ask(address, { headers: { accept: 'application/json' }, signal: signal === undefined ? limit : AbortSignal.any([signal, limit]) });
    } catch (error) {
      if (signal?.aborted === true) throw new SignInTrouble('stopped', 'stopped');
      throw new SignInTrouble('unreachable', cause(error));
    }
    if (!response.ok) {
      await response.body?.cancel();
      continue;
    }
    const read = (await response.json().catch(() => undefined)) as unknown;
    if (typeof read === 'object' && read !== null) return read as Raw;
  }
  return undefined;
}

/** Where a well-known document of `address` may be: with its path after the name, then without. */
const wellKnown = (address: string, name: string): string[] => {
  const url = new URL(address);
  const path = url.pathname.replace(/\/$/, '');
  return [...new Set([`${url.origin}/.well-known/${name}${path}`, `${url.origin}/.well-known/${name}`])];
};

interface Place {
  readonly issuer: string;
  readonly authorize: string;
  readonly token: string;
  readonly register?: string;
  readonly revoke?: string;
  readonly scope?: string;
  readonly authMethods?: readonly string[];
}

/** Where the service's keys come from, as it says itself. */
async function find(setup: SignInSetup, ask: typeof fetch): Promise<Place> {
  const { url, asks, signal } = setup;
  const named = parameter(asks, 'resource_metadata');
  const resource = await document(named === undefined ? wellKnown(url, 'oauth-protected-resource') : [safe(named, 'what it says of its sign-in')], ask, signal);
  // One that says nothing of it does as the protocol first had it: its own address is the server's too.
  const issuer = (resource === undefined ? undefined : texts(resource, 'authorization_servers')?.[0]) ?? new URL(url).origin;
  safe(issuer, 'its authorization server');
  const at = new URL(issuer);
  const path = at.pathname.replace(/\/$/, '');
  const server = await document([...new Set([`${at.origin}/.well-known/oauth-authorization-server${path}`, `${at.origin}/.well-known/openid-configuration${path}`, `${at.origin}${path}/.well-known/openid-configuration`])], ask, signal);
  if (server === undefined) throw new SignInTrouble('no-sign-in', `${issuer} says nothing of how to sign in`);
  // Another's document passed off as this one's would send the person, and the code, elsewhere.
  if (text(server, 'issuer')?.replace(/\/$/, '') !== issuer.replace(/\/$/, '')) throw new SignInTrouble('no-sign-in', `${issuer} names itself otherwise: ${text(server, 'issuer') ?? 'nothing'}`);
  const authorize = text(server, 'authorization_endpoint');
  const token = text(server, 'token_endpoint');
  if (authorize === undefined || token === undefined) throw new SignInTrouble('no-sign-in', `${issuer} does not say where to sign in`);
  // One that says nothing of it may still check it, and one that does not only ignores it; one that says it cannot is not used.
  const challenges = texts(server, 'code_challenge_methods_supported');
  if (challenges !== undefined && !challenges.includes('S256')) throw new SignInTrouble('no-sign-in', `${issuer} does not check S256 challenges`);
  const wanted = setup.client?.scope ?? parameter(asks, 'scope') ?? (resource === undefined ? undefined : texts(resource, 'scopes_supported')?.join(' '));
  // Without it, some give no way to a new key, and the person would sign in again every hour.
  const lasting = setup.client?.scope === undefined && wanted !== undefined && wanted !== '' && !wanted.split(' ').includes('offline_access') && texts(server, 'scopes_supported')?.includes('offline_access') === true;
  const register = text(server, 'registration_endpoint');
  const revoke = text(server, 'revocation_endpoint');
  const authMethods = texts(server, 'token_endpoint_auth_methods_supported');
  return {
    issuer,
    authorize: safe(authorize, 'its sign-in page'),
    token: safe(token, 'where it gives its keys'),
    ...(register === undefined ? {} : { register: safe(register, 'where it registers clients') }),
    ...(revoke === undefined ? {} : { revoke: safe(revoke, 'where it takes keys back') }),
    ...(wanted === undefined || wanted === '' ? {} : { scope: lasting ? `${wanted} offline_access` : wanted }),
    ...(authMethods === undefined ? {} : { authMethods }),
  };
}

interface Client {
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly authMethod?: string;
}

/** Sends something and reads its JSON; what it is refused with is in its words. */
async function post(address: string, init: RequestInit, ask: typeof fetch, signal: AbortSignal | undefined): Promise<{ readonly ok: boolean; readonly status: number; readonly body: Raw }> {
  const limit = AbortSignal.timeout(ASK_MS);
  let response: Response;
  try {
    // Never sent on elsewhere: what goes out holds codes and secrets.
    response = await ask(address, { ...init, method: 'POST', redirect: 'error', signal: signal === undefined ? limit : AbortSignal.any([signal, limit]) });
  } catch (error) {
    if (signal?.aborted === true) throw new SignInTrouble('stopped', 'stopped');
    throw new SignInTrouble('unreachable', cause(error));
  }
  const said = await response.text();
  let body: Raw = {};
  try {
    const read = JSON.parse(said) as unknown;
    if (typeof read === 'object' && read !== null) body = read as Raw;
  } catch {
    // An older one answers as a form is sent.
    if (/^[\w.]+=/.test(said)) body = Object.fromEntries(new URLSearchParams(said));
  }
  return { ok: response.ok, status: response.status, body };
}
const refusal = (answer: { readonly status: number; readonly body: Raw }): string => [text(answer.body, 'error'), text(answer.body, 'error_description')].filter((one) => one !== undefined).join(': ') || `it answered ${String(answer.status)}`;

/** sccode as a client there: registered for this sign-in, so the way back is exactly the one open now. */
async function register(place: Place, back: string, ask: typeof fetch, signal: AbortSignal | undefined): Promise<Client> {
  if (place.register === undefined) throw new SignInTrouble('no-client', `${place.issuer} registers no client by itself`);
  const method = place.authMethods === undefined || place.authMethods.includes('none') ? 'none' : (['client_secret_basic', 'client_secret_post'].find((one) => place.authMethods!.includes(one)) ?? 'none');
  const answer = await post(
    place.register,
    {
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ client_name: 'sccode', redirect_uris: [back], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method, ...(place.scope === undefined ? {} : { scope: place.scope }) }),
    },
    ask,
    signal,
  );
  const clientId = text(answer.body, 'client_id');
  if (!answer.ok || clientId === undefined) throw new SignInTrouble('no-client', `${place.issuer} did not register sccode: ${refusal(answer)}`);
  const clientSecret = text(answer.body, 'client_secret');
  return { clientId, ...(clientSecret === undefined ? {} : { clientSecret, authMethod: text(answer.body, 'token_endpoint_auth_method') ?? method }) };
}

/** One request to where the keys are given, saying which client asks, the way it was registered. */
async function askForKey(place: { readonly token: string }, client: Client, form: Readonly<Record<string, string>>, ask: typeof fetch, signal: AbortSignal | undefined): Promise<{ readonly ok: boolean; readonly status: number; readonly body: Raw }> {
  const inHeader = client.clientSecret !== undefined && client.authMethod !== 'client_secret_post';
  // As a form writes it (RFC 6749, 2.3.1): a secret with a colon or a space in it stays whole.
  const written = (one: string): string => encodeURIComponent(one).replace(/%20/g, '+');
  return post(
    place.token,
    {
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...(inHeader ? { authorization: `Basic ${Buffer.from(`${written(client.clientId)}:${written(client.clientSecret!)}`).toString('base64')}` } : {}) },
      body: new URLSearchParams({ ...form, ...(inHeader ? {} : { client_id: client.clientId }), ...(client.clientSecret === undefined || inHeader ? {} : { client_secret: client.clientSecret }) }).toString(),
    },
    ask,
    signal,
  );
}

/** What an answer with a key in it adds to a grant. */
function keyIn(body: Raw): Pick<Grant, 'access' | 'refresh' | 'expires' | 'scope'> | undefined {
  const access = text(body, 'access_token');
  if (access === undefined) return undefined;
  const lasts = Number(body['expires_in']);
  const refresh = text(body, 'refresh_token');
  const scope = text(body, 'scope');
  return { access, ...(refresh === undefined ? {} : { refresh }), ...(Number.isFinite(lasts) && lasts > 0 ? { expires: new Date(Date.now() + lasts * 1000).toISOString() } : {}), ...(scope === undefined ? {} : { scope }) };
}

const escaped = (words: string): string => words.replace(/[&<>"]/g, (one) => `&#${String(one.charCodeAt(0))};`);
const shown = (title: string, words: string): string =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${escaped(title)}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.6 system-ui,sans-serif"><p>${escaped(words)}</p>`;

/**
 * Whose the keys are, in the token that says so. It came with them, straight from where they are given, over https: that
 * says who wrote it (OpenID Connect Core, 3.1.3.7). It must be for this client, and for this sign-in.
 */
function whoIn(body: Raw, clientId: string, nonce: string): { readonly email?: string } {
  let said: Raw;
  try {
    said = JSON.parse(Buffer.from((text(body, 'id_token') ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as Raw;
  } catch {
    throw new SignInTrouble('failed', 'who signed in was not said');
  }
  if (said['nonce'] !== nonce || ![said['aud']].flat().includes(clientId)) throw new SignInTrouble('denied', 'the answer is not for this sign-in');
  const email = text(said, 'email');
  return email === undefined ? {} : { email };
}

/** Signs in: opens the service's page through `open`, and gives its keys once the person came back. */
export async function signIn(setup: SignInSetup): Promise<Grant> {
  const ask = setup.fetch ?? fetch;
  const { signal } = setup;
  // Read each time: the person may stop it at any step.
  const stopped = (): boolean => signal?.aborted === true;
  safe(setup.url, 'the service');
  const place: Place = setup.place ?? (await find(setup, ask));
  const path = setup.place?.back ?? '/callback';
  const nonce = setup.place === undefined ? undefined : randomBytes(24).toString('base64url');
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  let server: HttpServer | undefined;
  try {
    let came!: (query: URLSearchParams) => void;
    const back = new Promise<URLSearchParams>((done) => (came = done));
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const say = (status: number, words: string): void => {
        response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' });
        response.end(shown(setup.page.title, words));
      };
      if (url.pathname !== path) return say(404, setup.page.failed);
      // Any page the browser has open can ask for this address: only the one that brings the state back is the service's.
      if (url.searchParams.get('state') !== state) return say(400, setup.page.failed);
      say(200, url.searchParams.has('code') ? setup.page.done : setup.page.failed);
      came(url.searchParams);
    });
    const listening = server;
    await new Promise<void>((done, fail) => {
      listening.once('error', (error) => fail(new SignInTrouble('failed', `no port could be opened on this computer: ${error.message}`)));
      listening.listen(0, '127.0.0.1', done);
    });
    const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}${path}`;
    const own = setup.client?.clientId;
    let client: Client = own === undefined ? await register(place, address, ask, signal) : { clientId: own, ...(setup.client?.clientSecret === undefined ? {} : { clientSecret: setup.client.clientSecret, authMethod: place.authMethods?.includes('client_secret_basic') === false ? 'client_secret_post' : 'client_secret_basic' }) };
    if (stopped()) throw new SignInTrouble('stopped', 'stopped');
    const to = new URL(place.authorize);
    const asked = { response_type: 'code', client_id: client.clientId, redirect_uri: address, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: setup.url, ...(place.scope === undefined ? {} : { scope: place.scope }), ...(nonce === undefined ? {} : { nonce }), ...setup.place?.also };
    for (const [name, value] of Object.entries(asked)) to.searchParams.set(name, value);
    setup.open(to.href);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let halt: (() => void) | undefined;
    const query = await Promise.race([
      back,
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new SignInTrouble('slow', 'no one came back from the sign-in page in time')), setup.waitMs ?? WAIT_MS);
        halt = () => fail(new SignInTrouble('stopped', 'stopped'));
        if (stopped()) halt();
        signal?.addEventListener('abort', halt, { once: true });
      }),
    ]).finally(() => {
      clearTimeout(timer);
      if (halt !== undefined) signal?.removeEventListener('abort', halt);
    });
    const code = query.get('code');
    if (code === null) throw new SignInTrouble('denied', [query.get('error'), query.get('error_description')].filter((one) => one !== null).join(': ') || 'the service gave no code');
    // One that says who it is on the way back is who was asked (RFC 9207).
    const from = query.get('iss');
    if (from !== null && from.replace(/\/$/, '') !== place.issuer.replace(/\/$/, '')) throw new SignInTrouble('denied', `another server answered: ${from}`);
    const named = setup.place === undefined ? null : query.get('client_id');
    if (named !== null && named !== '') client = { ...client, clientId: named };
    const answer = await askForKey(place, client, { grant_type: 'authorization_code', code, redirect_uri: address, code_verifier: verifier, resource: setup.url }, ask, signal);
    const key = answer.ok ? keyIn(answer.body) : undefined;
    if (key === undefined) throw new SignInTrouble('failed', `no key was given: ${refusal(answer)}`);
    return { url: setup.url, issuer: place.issuer, tokenEndpoint: place.token, ...(place.revoke === undefined ? {} : { revocationEndpoint: place.revoke }), ...client, ...key, ...(nonce === undefined ? {} : whoIn(answer.body, client.clientId, nonce)), at: new Date().toISOString() };
  } finally {
    // The page it showed is let out first; nothing listens after.
    server?.close();
  }
}

/** Where one service's keys are kept. */
export interface Keeping {
  read(): Grant | undefined;
  write(grant: Grant | undefined): void;
}

/** New keys being brought now, by what brings them: two who ask at once wait for the same one, for it is good once. */
const bringing = new Map<string, Promise<string | undefined>>();

/** The key of a service signed in to: the one kept, or a new one when it ends or is refused; none once that is over. */
export function withGrant(keeping: Keeping, ask: typeof fetch = fetch): Auth {
  /** The one last given here: when that is refused, and another is kept by now, that one is tried first. */
  let given: string | undefined;
  const renew = async (grant: Grant): Promise<string | undefined> => {
    const answer = await askForKey({ token: grant.tokenEndpoint }, grant, { grant_type: 'refresh_token', refresh_token: grant.refresh!, resource: grant.url }, ask, undefined);
    const key = answer.ok ? keyIn(answer.body) : undefined;
    if (key !== undefined) {
      // Signed out, or signed in anew, while this was on its way: that stands, and this key is nobody's.
      const now = keeping.read();
      if (now?.refresh !== grant.refresh) return now?.access;
      const { expires: _expires, ...rest } = grant;
      keeping.write({ ...rest, ...key });
      return key.access;
    }
    // Another program of the person's may have brought one with the same words a moment ago.
    const now = keeping.read();
    if (now !== undefined && now.access !== grant.access) return now.access;
    // Refused for good; anything else (the server down, or asked too often) leaves the sign-in as it is.
    if (answer.status >= 400 && answer.status < 500 && answer.status !== 408 && answer.status !== 429) {
      keeping.write(undefined);
      return undefined;
    }
    return grant.access;
  };
  return {
    async token(fresh = false) {
      const grant = keeping.read();
      if (grant === undefined) return undefined;
      const ending = grant.expires !== undefined && Date.parse(grant.expires) - Date.now() < EARLY_MS;
      const wanted = ending || (fresh && (given === undefined || given === grant.access));
      if (!wanted) return (given = grant.access);
      if (grant.refresh === undefined) {
        if (fresh) keeping.write(undefined);
        return fresh ? undefined : grant.access;
      }
      let work = bringing.get(grant.refresh);
      if (work === undefined) {
        const { refresh } = grant;
        work = renew(grant)
          .catch(() => grant.access)
          .finally(() => bringing.delete(refresh));
        bringing.set(refresh, work);
      }
      return (given = await work);
    },
  };
}

/** Tells the service its keys are no longer wanted; whether it hears is not waited on by anyone. */
export async function signOut(grant: Grant, ask: typeof fetch = fetch): Promise<void> {
  if (grant.revocationEndpoint === undefined) return;
  for (const [token, hint] of [[grant.refresh, 'refresh_token'], [grant.access, 'access_token']] as const) {
    if (token !== undefined) await askForKey({ token: grant.revocationEndpoint }, grant, { token, token_type_hint: hint }, ask, undefined).catch(() => undefined);
  }
}
