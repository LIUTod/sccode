/**
 * A service may send a request on to another address. `fetch` goes there by itself and leaves behind only
 * `Authorization` and cookies; a key in a header of another name (`x-api-key`, `x-goog-api-key`, one a person gave a
 * service they connected) would go along, to whoever stands there. Here it stays: to another site only the headers go
 * that say what the request is.
 */

type Fetch = typeof globalThis.fetch;

/** Say what is asked for and by which program; nothing of the person's. */
const PLAIN: ReadonlySet<string> = new Set(['accept', 'accept-encoding', 'accept-language', 'content-encoding', 'content-language', 'content-type', 'range', 'user-agent']);
/** Left behind by `fetch` itself. */
const LEFT: ReadonlySet<string> = new Set(['authorization', 'cookie', 'host', 'proxy-authorization']);
const MOVED: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
/** As many as `fetch` follows. */
const MOST = 20;

/** The same site: also when only http became https. */
const same = (from: URL, to: URL): boolean => from.origin === to.origin || (from.hostname === to.hostname && from.protocol === 'http:' && to.protocol === 'https:' && from.port === '' && to.port === '');

/** `fetch`, with which a key stays at the site it was sent to. */
export function keepingKeys(fetch: Fetch): Fetch {
  return async (input, init) => {
    if (input instanceof Request || (init?.redirect ?? 'follow') !== 'follow') return fetch(input, init);
    let headers = new Headers(init?.headers);
    if (![...headers.keys()].some((name) => !PLAIN.has(name) && !LEFT.has(name))) return fetch(input, init);
    let at = new URL(String(input));
    let { method = 'GET', body, ...rest } = init ?? {};
    for (let hops = 0; ; hops += 1) {
      const answer = await fetch(at, { ...rest, method, headers, ...(body === undefined ? {} : { body }), redirect: 'manual' });
      const location = MOVED.has(answer.status) ? answer.headers.get('location') : null;
      if (location === null || !URL.canParse(location, at.href)) return answer;
      const next = new URL(location, at);
      void answer.body?.cancel().catch(() => {});
      if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new TypeError(`fetch failed: ${at.origin} sent the request on to an address that is not one of the web (${next.protocol})`);
      if (hops === MOST) throw new TypeError(`fetch failed: ${at.origin} sent the request on more than ${String(MOST)} times`);
      // As browsers do: what was sent is asked for again without it, except where the answer says to send the same.
      if ((answer.status === 303 && method !== 'HEAD') || (answer.status < 303 && method.toUpperCase() === 'POST')) {
        method = 'GET';
        body = undefined;
        headers = new Headers([...headers].filter(([name]) => !name.startsWith('content-')));
      } else if (body instanceof ReadableStream) throw new TypeError(`fetch failed: ${at.origin} sent on a request whose contents were already sent`);
      if (!same(at, next)) headers = new Headers([...headers].filter(([name]) => PLAIN.has(name)));
      at = next;
    }
  };
}

/** From here on every `fetch` of this process does so. Called once, before the certificates' (`certificates.ts`), which asks again through it. */
export function keepKeysAtTheirSite(): void {
  globalThis.fetch = keepingKeys(globalThis.fetch);
}
