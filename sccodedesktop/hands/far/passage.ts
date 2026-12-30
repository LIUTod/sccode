/**
 * The network of a browser whose session has its project on a server: `localhost` there is that server, as it is for
 * a command in the project, and so are the server's own name and address. Every other address goes as from this
 * computer, through the proxy it uses. The browser is given all of it as one SOCKS proxy (RFC 1928) that only this
 * computer can reach, for as long as the browser runs.
 */

import { connect, createServer, type Socket } from 'node:net';
import { connect as connectSafely } from 'node:tls';
import type { Duplex } from 'node:stream';

import type { NotThrough, Place, Ports } from './ports.ts';

export interface Passage {
  /** For the browser's command line. */
  readonly address: string;
  /** What the browser says of a request that came to nothing, as it would say it with no proxy between. */
  meant(url: string, error: string): string;
  /** The same of an address that was opened, looked into: why nobody gets through to the server's ports, or the server itself is not reached. */
  whyNot(url: string, error: string): Promise<string>;
  close(): void;
}

export interface PassageSetup {
  /** What the server is called. */
  readonly server: string;
  readonly ports: Ports;
  /** What else than `localhost` is that server: its name, its own addresses. */
  readonly names: () => readonly string[];
  /** The proxy an address is reached through from this computer; undefined: directly. */
  readonly wayOut: (origin: string) => string | undefined;
  /** Where it listens, for a test: a path. */
  readonly at?: string;
}

const bare = (host: string): string => host.replace(/^\[|\]$/g, '').toLowerCase();
/** This computer by any of its names for itself; where a program listens everywhere, `0.0.0.0` is what it says of it. */
const isItself = (host: string): boolean => /^(?:localhost|.+\.localhost|127(?:\.\d+){3}|::1|0\.0\.0\.0|::)$/.test(host);

/** What a place is called on the server; undefined when it does not lie on it. */
export function thereAs(host: string, names: readonly string[]): string | undefined {
  const its = bare(host);
  if (/^127\.|^::1$/.test(its)) return its;
  if (isItself(its)) return 'localhost';
  // By its name it is itself; an address of its own is one it has, which a program may listen at alone.
  if (names.some((name) => name.toLowerCase() === its)) return /^[\d.]+$|:/.test(its) ? its : 'localhost';
  return undefined;
}

/** Why nothing came of a connection there, in words. */
export const whySaid = (server: string, { host, port }: Place, why: NotThrough): string =>
  why.why === 'gone'
    ? `${server} is not reached: ${why.said}`
    : why.why === 'forbidden'
      ? `the ssh service of ${server} lets nobody through to its ports (AllowTcpForwarding in its sshd_config)`
      : `nothing takes connections at ${host}:${String(port)} on ${server}`;

/** What a connection from this computer says when it fails, as a browser says it. */
const AS_BROWSER: Readonly<Record<string, string>> = {
  ENOTFOUND: 'net::ERR_NAME_NOT_RESOLVED',
  EAI_AGAIN: 'net::ERR_NAME_NOT_RESOLVED',
  ECONNREFUSED: 'net::ERR_CONNECTION_REFUSED',
  ECONNRESET: 'net::ERR_CONNECTION_RESET',
  ETIMEDOUT: 'net::ERR_CONNECTION_TIMED_OUT',
  EHOSTUNREACH: 'net::ERR_ADDRESS_UNREACHABLE',
  ENETUNREACH: 'net::ERR_INTERNET_DISCONNECTED',
};
/** What a browser says when its proxy could not go on, or the other side ended without a word. */
const BY_PROXY = /ERR_(?:SOCKS_CONNECTION_FAILED|SOCKS_CONNECTION_HOST_UNREACHABLE|EMPTY_RESPONSE|CONNECTION_CLOSED|CONNECTION_RESET)/;
/** What came of a connection is told of so long after it. */
const LATELY_MS = 30_000;

class Closed extends Error {}
/** What comes on a connection, read by so many bytes; `done` gives back what was not taken, for whoever reads on. */
class Reader {
  readonly #from: Duplex;
  #had: Buffer = Buffer.alloc(0);
  #over = false;
  #more: (() => void) | undefined;
  readonly #heard = (chunk: Buffer): void => {
    this.#had = Buffer.concat([this.#had, chunk]);
    this.#more?.();
  };
  readonly #ended = (): void => {
    this.#over = true;
    this.#more?.();
  };
  constructor(from: Duplex) {
    this.#from = from;
    from.on('data', this.#heard).on('end', this.#ended).on('close', this.#ended);
  }
  async take(bytes: number): Promise<Buffer> {
    while (this.#had.length < bytes) {
      if (this.#over) throw new Closed('it ended');
      await new Promise<void>((done) => (this.#more = done));
    }
    const got = this.#had.subarray(0, bytes);
    this.#had = this.#had.subarray(bytes);
    return got;
  }
  /** An address as SOCKS writes it. */
  async place(): Promise<Place> {
    const kind = (await this.take(1))[0];
    const host =
      kind === 1
        ? [...(await this.take(4))].join('.')
        : kind === 4
          ? new URL(`http://[${(await this.take(16)).toString('hex').replace(/(.{4})(?=.)/g, '$1:')}]`).hostname.slice(1, -1)
          : (await this.take((await this.take(1))[0]!)).toString('latin1');
    return { host, port: (await this.take(2)).readUInt16BE() };
  }
  done(): void {
    this.#from.pause();
    this.#from.off('data', this.#heard).off('end', this.#ended).off('close', this.#ended);
    if (this.#had.length > 0) this.#from.unshift(this.#had);
  }
}
const reply = (code: number): Buffer => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]);

const opened = (socket: Socket, event: 'connect' | 'secureConnect' = 'connect'): Promise<Socket> =>
  new Promise((done, fail) => {
    socket.once(event, () => {
      socket.off('error', fail);
      socket.on('error', () => undefined);
      done(socket);
    });
    socket.once('error', fail);
  });
class NoProxy extends Error {
  readonly says: string;
  constructor(says: string) {
    super(says);
    this.says = says;
  }
}
/** A connection from this computer to that place, through a proxy when one is given. */
async function fromHere({ host, port }: Place, proxy: string | undefined): Promise<Socket> {
  if (proxy === undefined) return opened(connect({ host, port }));
  const { protocol, hostname, port: at, username, password } = new URL(proxy);
  const isSocks = protocol.startsWith('socks');
  const target = { host: bare(hostname), port: Number(at) || (isSocks ? 1080 : protocol === 'https:' ? 443 : 80) };
  let socket: Socket;
  try {
    socket = protocol === 'https:' ? await opened(connectSafely({ ...target, servername: target.host }), 'secureConnect') : await opened(connect(target));
  } catch {
    throw new NoProxy('net::ERR_PROXY_CONNECTION_FAILED');
  }
  const from = new Reader(socket);
  try {
    if (isSocks) {
      const [user, word] = [username, password].map((one) => Buffer.from(decodeURIComponent(one))) as [Buffer, Buffer];
      socket.write(Buffer.from(user.length === 0 ? [5, 1, 0] : [5, 2, 0, 2]));
      const [, way] = await from.take(2);
      if (way === 2) {
        socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([word.length]), word]));
        if ((await from.take(2))[1] !== 0) throw new Closed('refused');
      } else if (way !== 0) throw new Closed('refused');
      const name = Buffer.from(host, 'latin1');
      const last = Buffer.alloc(2);
      last.writeUInt16BE(port);
      socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, last]));
      const [, code] = await from.take(3);
      if (code !== 0) throw new Closed('refused');
      await from.place();
      from.done();
      return socket;
    }
    const name = `${host.includes(':') ? `[${host}]` : host}:${String(port)}`;
    const key = username === '' ? '' : `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(username)}:${decodeURIComponent(password)}`).toString('base64')}\r\n`;
    socket.write(`CONNECT ${name} HTTP/1.1\r\nHost: ${name}\r\n${key}\r\n`);
    // Byte by byte: what follows its answer is the other side's already.
    let head = '';
    while (!head.endsWith('\r\n\r\n')) {
      if (head.length > 65_536) throw new Closed('too long');
      head += (await from.take(1)).toString('latin1');
    }
    if (!/^HTTP\/1\.\d 2\d\d/.test(head)) throw new Closed(head.slice(0, 60));
    from.done();
    return socket;
  } catch {
    socket.destroy();
    throw new NoProxy('net::ERR_TUNNEL_CONNECTION_FAILED');
  }
}

export async function openPassage({ server: its, ports, names, wayOut, at }: PassageSetup): Promise<Passage> {
  /** By the place: what the last connection to it from this computer came to. */
  const last = new Map<string, { readonly error: string; readonly at: number }>();
  const all = new Set<Socket>();

  const serve = async (socket: Socket): Promise<void> => {
    const from = new Reader(socket);
    const [version, ways] = await from.take(2);
    if (version !== 5) throw new Closed('no SOCKS');
    await from.take(ways!);
    socket.write(Buffer.from([5, 0]));
    const [, wanted] = await from.take(3);
    const place = await from.place();
    from.done();
    if (wanted !== 1) return void socket.end(reply(7));
    const there = thereAs(place.host, names());
    if (there !== undefined) {
      socket.write(reply(0));
      return ports.join({ host: there, port: place.port }, socket);
    }
    const key = `${bare(place.host)}:${String(place.port)}`;
    const origin = `${place.port === 443 ? 'https' : 'http'}://${place.host.includes(':') ? `[${place.host}]` : place.host}${place.port === 443 || place.port === 80 ? '' : `:${String(place.port)}`}`;
    try {
      const other = await fromHere(place, wayOut(origin));
      last.delete(key);
      if (socket.destroyed) return void other.destroy();
      socket.once('close', () => other.destroy());
      other.once('close', () => socket.destroy());
      socket.write(reply(0));
      socket.pipe(other);
      other.pipe(socket);
    } catch (error) {
      last.set(key, { error: error instanceof NoProxy ? error.says : (AS_BROWSER[(error as NodeJS.ErrnoException).code ?? ''] ?? 'net::ERR_CONNECTION_FAILED'), at: Date.now() });
      socket.end(reply(4));
    }
  };
  const server = createServer((socket) => {
    all.add(socket);
    socket.once('close', () => all.delete(socket));
    socket.on('error', () => undefined);
    serve(socket).catch(() => socket.destroy());
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    if (at === undefined) server.listen(0, '127.0.0.1', done);
    else server.listen(at, done);
  });
  server.on('error', () => undefined);
  const found = server.address();

  const placeOf = (url: string): (Place & { readonly there: boolean }) | undefined => {
    if (!URL.canParse(url)) return undefined;
    const { protocol, hostname, port } = new URL(url);
    if (!/^(?:https?|wss?):$/.test(protocol)) return undefined;
    const its = Number(port) || (/^(?:https|wss):$/.test(protocol) ? 443 : 80);
    const host = thereAs(hostname, names());
    return { host: host ?? bare(hostname), port: its, there: host !== undefined };
  };
  const passage: Passage = {
    address: typeof found === 'object' && found !== null ? `socks5://127.0.0.1:${String(found.port)}` : String(found),
    meant(url, error) {
      if (!BY_PROXY.test(error)) return error;
      const place = placeOf(url);
      if (place === undefined) return error;
      if (place.there) return ports.failed(place) === 'refused' ? 'net::ERR_CONNECTION_REFUSED' : error;
      const failed = last.get(`${place.host}:${String(place.port)}`);
      return failed === undefined || Date.now() - failed.at > LATELY_MS ? error : failed.error;
    },
    async whyNot(url, error) {
      const place = BY_PROXY.test(error) ? placeOf(url) : undefined;
      const why = place?.there === true ? await ports.whyNot(place) : undefined;
      return why === undefined || why.why === 'refused' ? passage.meant(url, error) : whySaid(its, place!, why);
    },
    close() {
      server.close();
      for (const socket of all) socket.destroy();
    },
  };
  return passage;
}
