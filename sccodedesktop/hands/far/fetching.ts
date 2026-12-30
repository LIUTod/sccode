/** Pages of a project on a server read as text: an address that lies there is asked there, every other one as ever. */

import { request, type IncomingMessage } from 'node:http';
import { request as requestSafely } from 'node:https';
import { type Duplex, duplexPair, Readable } from 'node:stream';
import { connect as connectSafely } from 'node:tls';

import { thereAs, whySaid } from './passage.ts';
import type { Place, Ports } from './ports.ts';

const MOST_TURNS = 20;

export function fetchThere(setup: { readonly server: string; readonly ports: Ports; readonly names: () => readonly string[]; readonly otherwise?: typeof fetch }): typeof fetch {
  const { server, ports, names, otherwise = fetch } = setup;
  const placeOf = ({ protocol, hostname, port }: URL): Place | undefined => {
    const host = thereAs(hostname, names());
    return host === undefined ? undefined : { host, port: Number(port) || (protocol === 'https:' ? 443 : 80) };
  };
  const once = async (url: URL, place: Place, headers: Headers, signal: AbortSignal | undefined): Promise<IncomingMessage> => {
    const open = (): Duplex => {
      const [mine, its] = duplexPair();
      // One that is cut off cuts off the other; one that has ended has said all it had.
      its.once('close', () => void (its.writableEnded || mine.destroy()));
      mine.once('close', () => its.destroy());
      ports.join(place, its);
      return url.protocol === 'https:' ? connectSafely({ socket: mine, servername: url.hostname }) : mine;
    };
    try {
      return await new Promise<IncomingMessage>((done, fail) => {
        const asked = (url.protocol === 'https:' ? requestSafely : request)(url, { headers: { host: url.host, ...Object.fromEntries(headers) }, createConnection: open as never, ...(signal === undefined ? {} : { signal }) }, done);
        asked.once('error', fail);
        asked.end();
      });
    } catch (error) {
      const why = await ports.whyNot(place);
      throw new TypeError('fetch failed', { cause: why === undefined ? error : new Error(whySaid(server, place, why)) });
    }
  };
  return async (input, init) => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    const signal = init?.signal ?? undefined;
    const headers = new Headers(init?.headers);
    for (let turns = 0; ; turns += 1) {
      const place = placeOf(url);
      if (place === undefined) return otherwise(url.href, init);
      const came = await once(url, place, headers, signal);
      const { statusCode = 200, statusMessage, headers: its } = came;
      const to = statusCode >= 300 && statusCode < 400 && its.location !== undefined && URL.canParse(its.location, url.href) ? new URL(its.location, url) : undefined;
      if (to !== undefined && /^https?:$/.test(to.protocol)) {
        came.resume();
        if (turns >= MOST_TURNS) throw new TypeError('fetch failed', { cause: new Error('it leads on without end') });
        url = to;
        continue;
      }
      const bare = [204, 205, 304].includes(statusCode);
      if (bare) came.resume();
      const response = new Response(bare ? null : (Readable.toWeb(came) as ReadableStream<Uint8Array>), {
        status: statusCode,
        statusText: statusMessage ?? '',
        headers: Object.entries(its).flatMap(([name, value]) => (value === undefined ? [] : [value].flat().map((one): [string, string] => [name, one]))),
      });
      Object.defineProperty(response, 'url', { value: url.href });
      return response;
    }
  };
}
