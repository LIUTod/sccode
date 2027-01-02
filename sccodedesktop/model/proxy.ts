/**
 * Model services and web pages through the proxy the environment names (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`), as
 * a terminal's own tools go: many people (in China, behind a company's network) reach nothing without one. Node's own
 * fetch ignores those variables unless told; the desktop's main process tells the service it starts
 * (`NODE_USE_ENV_PROXY`), and a process started some other way (the service on its own) calls
 * this once, first thing.
 *
 * Where the environment names none, the system's: the window asks the system for each address in use and says so to the
 * service (`session/systemproxy.ts`). Each address goes its own way, as a system with a list of rules has it.
 */

import * as http from 'node:http';
import { networkInterfaces } from 'node:os';

type Env = Readonly<Record<string, string | undefined>>;

/** Node's own way to send fetch and http through the environment's proxy (Node 24; absent in older ones). */
const fromNode = (http as unknown as { setGlobalProxyFromEnv?: (env: Env) => unknown }).setGlobalProxyFromEnv;

/**
 * Whether a proxy was set from `env`; nothing is done when none is named, when Node was already told, or when this
 * Node cannot (older than 24: then only `NODE_USE_ENV_PROXY` at start, where supported, helps).
 */
export function useEnvironmentProxy(env: Env = process.env, set: ((env: Env) => unknown) | null = fromNode ?? null): boolean {
  if (env['NODE_USE_ENV_PROXY'] === '1' || set === null) return false;
  const named = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some((name) => (env[name] ?? '') !== '');
  if (!named) return false;
  set(env);
  return true;
}

/** What the system answers for an address (its origin; `*`: any other), as it says it: `PROXY 127.0.0.1:7890; DIRECT`. */
export type Ways = Readonly<Record<string, string>>;

/** One answer: through a proxy, or directly; `unusable`: directly because the only one named is of a kind that cannot be used. */
export interface Way {
  readonly proxy?: string;
  readonly unusable?: string;
}

/** The first that can be used counts, as in a browser. */
export function wayOf(answer: string): Way {
  let unusable: string | undefined;
  for (const one of answer.split(';')) {
    const [kind = '', at = ''] = one.trim().split(/\s+/);
    if (/^DIRECT$/i.test(kind)) break;
    const scheme = ({ PROXY: 'http', HTTPS: 'https' } as Record<string, string>)[kind.toUpperCase()];
    if (at === '' || !URL.canParse(`http://${at}`)) continue;
    if (scheme !== undefined) return { proxy: `${scheme}://${at}` };
    unusable ??= `${kind.toLowerCase()}://${at}`;
  }
  return unusable === undefined ? {} : { unusable };
}

/** What fetch hands its requests to, as much of it as is used here. */
export interface Dispatcher {
  dispatch(options: { readonly origin?: string | URL }, handler: unknown): boolean;
  close?(): Promise<void>;
}

/** Where fetch looks for it, at each request. */
const GLOBAL = Symbol.for('undici.globalDispatcher.1');
const global = globalThis as unknown as Record<symbol, Dispatcher | undefined>;

/**
 * How long a connection nothing goes over is kept. Node leaves one after 4 s: after each longer command, and each
 * pause of the person's, the next question first made a new one, which through a proxy or to a service far away takes
 * more than a second. Less than the minute after which many servers close theirs.
 */
export const KEPT_MS = 55_000;

/** The same kind of agent as Node's own, keeping its connections; Node's own where it cannot be made. */
function keeping(own: Dispatcher | undefined, more: Readonly<Record<string, unknown>> = {}): Dispatcher | undefined {
  try {
    return own === undefined ? undefined : new (own.constructor as new (options: object) => Dispatcher)({ ...more, keepAliveTimeout: KEPT_MS });
  } catch {
    return own;
  }
}

/** Node's own agent for a proxy: it is set for all requests and taken off again at once. */
function fromNodeFor(url: string): Dispatcher | undefined {
  const restore = fromNode?.({ HTTPS_PROXY: url, HTTP_PROXY: url }) as (() => void) | undefined;
  const agent = global[GLOBAL];
  restore?.();
  return keeping(agent, { httpProxy: url, httpsProxy: url, noProxy: '' });
}

/** What has gone over the network since is asked anew: every connection kept from before is left. */
let fresh: (() => void) | undefined;
/** The computer slept, or its network is another: connections from before may be dead without a word of it. */
export const leaveKept = (): void => fresh?.();

/** The addresses this computer has on its networks. */
function ownAddresses(): string {
  try {
    return Object.values(networkInterfaces()).flatMap((all) => (all ?? []).filter((one) => !one.internal).map((one) => one.address)).sort().join(' ');
  } catch {
    return '';
  }
}
let had: string | undefined;
/** Before each question: on another network than at the last one, it goes over new connections. */
export function onThisNetwork(addresses: () => string = ownAddresses): void {
  const now = addresses();
  if (had !== undefined && had !== now) leaveKept();
  had = now;
}

/** From here on connections are kept. Called once, after the environment's proxy is set: `through`, the environment that one is from. */
export function keepConnections(through: Env = {}): void {
  const named = (name: string): string | undefined => through[name] ?? through[name.toUpperCase()];
  const proxies = Object.fromEntries([['httpProxy', named('http_proxy')], ['httpsProxy', named('https_proxy')], ['noProxy', named('no_proxy')]].filter(([, value]) => value !== undefined));
  // Node makes its agent once anything of fetch is used.
  void new Headers();
  const own = global[GLOBAL];
  const set = (): void => {
    const before = plain === undefined ? global[GLOBAL] : plain.dispatcher;
    const kept = keeping(own, proxies);
    if (kept === undefined || kept === own) return;
    if (plain === undefined) global[GLOBAL] = kept;
    else plain = { dispatcher: kept };
    if (before !== own) void before?.close?.().catch(() => undefined);
  };
  set();
  fresh = () => {
    set();
    for (const [url, agent] of agents) {
      const next = fromNodeFor(url);
      if (next === undefined) continue;
      agents.set(url, next);
      void agent.close?.().catch(() => undefined);
    }
  };
}

let ways = new Map<string, Way>();
const agents = new Map<string, Dispatcher>();
/** What was there before the first that goes its own way. */
let plain: { readonly dispatcher: Dispatcher | undefined } | undefined;

/** The proxies in use for the system's sake, the general one first; and one it names that cannot be used, if any. */
export const systemProxies = (): string[] => [...new Set([ways.get('*'), ...ways.values()].flatMap((way) => way?.proxy ?? []))];
export const unusableProxy = (): string | undefined => [...ways.values()].find((way) => way.unusable !== undefined)?.unusable;
/** How any address is reached that the system was not asked about. */
export const otherWay = (): Way => ways.get('*') ?? {};
/** How an address is reached now: as the system says of it, else of any other; this computer itself, directly. */
export function wayTo(origin: string): Way {
  const { hostname } = new URL(origin);
  return /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|\[::1\])$/.test(hostname) ? {} : (ways.get(origin) ?? otherWay());
}

/** The system's answers hold from the next request on; what is under way ends as it began. None: as without them. */
export function useSystemProxy(said: Ways, agentFor: (url: string) => Dispatcher | undefined = fromNodeFor, direct?: Dispatcher): void {
  ways = new Map(Object.entries(said).map(([origin, answer]) => [origin, wayOf(answer)]));
  const used = systemProxies();
  for (const [url, agent] of agents) {
    if (used.includes(url)) continue;
    agents.delete(url);
    void agent.close?.().catch(() => undefined);
  }
  for (const url of used) {
    const agent = agents.get(url) ?? agentFor(url);
    if (agent !== undefined) agents.set(url, agent);
  }
  if (agents.size === 0) {
    if (plain !== undefined) global[GLOBAL] = plain.dispatcher;
    plain = undefined;
    return;
  }
  plain ??= { dispatcher: global[GLOBAL] };
  global[GLOBAL] = {
    dispatch(options, handler) {
      const { proxy } = options.origin === undefined ? {} : wayTo(String(options.origin));
      // With none in use any more, what is still under way goes as without them.
      return (agents.get(proxy ?? '') ?? direct ?? plain?.dispatcher ?? global[GLOBAL]!).dispatch(options, handler);
    },
  };
}

let heard: (() => void) | undefined;
/** A model service could not be reached: the system may go another way by now, so its answers are asked for again. */
export const onUnreached = (listener: () => void): void => void (heard = listener);
export const unreached = (): void => heard?.();
