/** The environment's proxy: used when one is named, left alone otherwise or when Node was already told. And the system's, address by address. */

import { afterEach, describe, expect, it } from 'vitest';

import { failureKind, wordsOf } from './failures.ts';
import { KEPT_MS, keepConnections, leaveKept, onThisNetwork, systemProxies, unusableProxy, useEnvironmentProxy, useSystemProxy, wayOf, type Dispatcher } from './proxy.ts';
import { APIConnectionError } from './wire/errors.ts';

describe('the environment\'s proxy', () => {
  it('named: set once from it; none named, or Node already told: nothing done', () => {
    const calls: unknown[] = [];
    const set = (env: unknown): void => void calls.push(env);
    expect(useEnvironmentProxy({ HTTPS_PROXY: 'http://127.0.0.1:7890' }, set)).toBe(true);
    expect(useEnvironmentProxy({ http_proxy: 'http://127.0.0.1:7890' }, set)).toBe(true);
    expect(useEnvironmentProxy({}, set)).toBe(false);
    expect(useEnvironmentProxy({ HTTPS_PROXY: '' }, set)).toBe(false);
    expect(useEnvironmentProxy({ HTTPS_PROXY: 'http://127.0.0.1:7890', NODE_USE_ENV_PROXY: '1' }, set)).toBe(false);
    expect(calls).toHaveLength(2);
    // A Node that cannot: nothing done, and said so by the answer.
    expect(useEnvironmentProxy({ HTTPS_PROXY: 'http://127.0.0.1:7890' }, null)).toBe(false);
  });
});

describe('the system\'s proxy', () => {
  afterEach(() => useSystemProxy({}));

  it('is read as the system says it: the first that can be used, and one that cannot is named', () => {
    expect(wayOf('PROXY 127.0.0.1:7890; DIRECT')).toEqual({ proxy: 'http://127.0.0.1:7890' });
    expect(wayOf('HTTPS proxy.example:443')).toEqual({ proxy: 'https://proxy.example:443' });
    expect(wayOf('SOCKS5 127.0.0.1:1080; PROXY 127.0.0.1:7890')).toEqual({ proxy: 'http://127.0.0.1:7890' });
    expect(wayOf('DIRECT; PROXY 127.0.0.1:7890')).toEqual({});
    expect(wayOf('SOCKS5 127.0.0.1:1080; DIRECT')).toEqual({ unusable: 'socks5://127.0.0.1:1080' });
    expect(wayOf('SOCKS 127.0.0.1:1080')).toEqual({ unusable: 'socks://127.0.0.1:1080' });
    expect(wayOf('')).toEqual({});
  });

  it('each address goes its own way, from the next request on; this computer itself always directly', async () => {
    const went: string[] = [];
    const stopped = (by: string): Dispatcher => ({
      dispatch({ origin }) {
        went.push(`${String(origin)} ${by}`);
        throw new Error('gone no further');
      },
      close: async () => void went.push(`${by} closed`),
    });
    const ask = (url: string): Promise<unknown> => fetch(url).catch(() => undefined);
    const use = (ways: Record<string, string>): void => useSystemProxy(ways, (url) => stopped(url), stopped('direct'));
    use({ '*': 'DIRECT', 'https://one.example': 'PROXY a.example:1' });
    await ask('https://one.example/v1');
    await ask('https://two.example/v1');
    use({ '*': 'PROXY b.example:2', 'https://one.example': 'DIRECT' });
    await ask('https://one.example/v1');
    await ask('https://two.example/v1');
    await ask('http://127.0.0.1:4999/v1');
    await ask('http://localhost:4999/v1');
    expect(went).toEqual(['https://one.example http://a.example:1', 'https://two.example direct', 'http://a.example:1 closed', 'https://one.example direct', 'https://two.example http://b.example:2', 'http://127.0.0.1:4999 direct', 'http://localhost:4999 direct']);
    expect(systemProxies()).toEqual(['http://b.example:2']);
  });

  it('what is under way when the system\'s proxy is turned off goes on directly', () => {
    const GLOBAL = Symbol.for('undici.globalDispatcher.1');
    const held = globalThis as unknown as Record<symbol, Dispatcher | undefined>;
    const before = held[GLOBAL];
    const went: string[] = [];
    const agent = (name: string): Dispatcher => ({ dispatch: () => went.push(name) > 0 });
    held[GLOBAL] = agent('directly');
    try {
      useSystemProxy({ '*': 'PROXY 127.0.0.1:7890' }, () => agent('through it'));
      const inUse = held[GLOBAL]!;
      inUse.dispatch({ origin: 'https://one.example' }, {});
      useSystemProxy({ '*': 'DIRECT' });
      inUse.dispatch({ origin: 'https://two.example' }, {});
      expect(went).toEqual(['through it', 'directly']);
    } finally {
      held[GLOBAL] = before;
    }
  });

  it('Node gives an agent for a proxy, and is left as it was', () => {
    const GLOBAL = Symbol.for('undici.globalDispatcher.1');
    const held = globalThis as unknown as Record<symbol, unknown>;
    useSystemProxy({});
    const before = held[GLOBAL];
    useSystemProxy({ '*': 'PROXY 127.0.0.1:7890' });
    expect(held[GLOBAL]).not.toBe(before);
    useSystemProxy({});
    expect(held[GLOBAL]).toBe(before);
  });

  it('a connection that failed on it is the proxy\'s, and so is one that failed where the system names only one that cannot be used', () => {
    const refused = Object.assign(new APIConnectionError('Connection error.'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:7890'), { code: 'ECONNREFUSED', address: '127.0.0.1', port: 7890 }) });
    const lost = Object.assign(new APIConnectionError('Connection error.'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND one.example'), { code: 'ENOTFOUND' }) });
    expect(failureKind(refused, false, {})).toBe('unreachable');
    useSystemProxy({ '*': 'PROXY 127.0.0.1:7890' });
    expect(failureKind(refused, false, {})).toBe('proxy');
    expect(failureKind(lost, false, {})).toBe('unreachable');
    useSystemProxy({ '*': 'SOCKS5 127.0.0.1:1080; DIRECT' });
    expect(unusableProxy()).toBe('socks5://127.0.0.1:1080');
    expect(failureKind(lost, false, {})).toBe('proxy');
    expect(wordsOf(lost)).toContain('the system\'s proxy is SOCKS (socks5://127.0.0.1:1080), which sccode cannot use');
    // One it had reached and that broke later is not of it.
    expect(failureKind(lost, true, {})).toBe('unreachable');
  });
});

describe('connections nothing goes over', () => {
  const GLOBAL = Symbol.for('undici.globalDispatcher.1');
  const now = (): object | undefined => (globalThis as unknown as Record<symbol, object | undefined>)[GLOBAL];
  /** What the agent was made with, as it holds it itself. */
  const keeps = (agent: object): unknown => {
    for (const one of Object.getOwnPropertySymbols(agent)) {
      const held = (agent as Record<symbol, unknown>)[one];
      if (typeof held === 'object' && held !== null && 'keepAliveTimeout' in held) return (held as { keepAliveTimeout: unknown }).keepAliveTimeout;
    }
    return undefined;
  };

  it('are kept for most of a minute, directly and through a proxy, and left after a sleep', () => {
    void new Headers();
    const own = now();
    try {
      keepConnections();
      const kept = now()!;
      expect(kept).not.toBe(own);
      expect(kept.constructor).toBe(own!.constructor);
      expect(keeps(kept)).toBe(KEPT_MS);
      leaveKept();
      expect(now()).not.toBe(kept);
      expect(keeps(now()!)).toBe(KEPT_MS);
      // While the system's proxy is in use, and once it is not.
      useSystemProxy({ '*': 'PROXY 127.0.0.1:7890' });
      const last = now();
      leaveKept();
      expect(now()).toBe(last);
      useSystemProxy({});
      expect(keeps(now()!)).toBe(KEPT_MS);
    } finally {
      (globalThis as unknown as Record<symbol, object | undefined>)[GLOBAL] = own;
    }
  });

  it('are left where the computer is on another network by the next question', () => {
    void new Headers();
    const own = now();
    try {
      keepConnections();
      onThisNetwork(() => 'home');
      const kept = now();
      onThisNetwork(() => 'home');
      expect(now()).toBe(kept);
      onThisNetwork(() => 'a café');
      expect(now()).not.toBe(kept);
      expect(keeps(now()!)).toBe(KEPT_MS);
    } finally {
      (globalThis as unknown as Record<symbol, object | undefined>)[GLOBAL] = own;
    }
  });

  it('go through the proxy of the environment they are made for, which need not be the process\'s own', () => {
    void new Headers();
    const own = now();
    const kinds = (agent: object): string[] => Object.getOwnPropertySymbols(agent).flatMap((one) => (/proxy agent/.test(String(one)) ? [(agent as Record<symbol, object>)[one]!.constructor.name] : []));
    const names = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'] as const;
    const before = names.map((name) => process.env[name]);
    for (const name of names) delete process.env[name];
    try {
      const env = { HTTPS_PROXY: 'http://10.0.0.1:3128', HTTP_PROXY: 'http://10.0.0.1:3128' };
      expect(useEnvironmentProxy(env)).toBe(true);
      expect(kinds(now()!)).toContain('ProxyAgent');
      const through = kinds(now()!);
      keepConnections(env);
      expect(now()).not.toBe(own);
      expect(kinds(now()!)).toEqual(through);
      const inside = Object.getOwnPropertySymbols(now()!).map((one) => (now() as Record<symbol, unknown>)[one]);
      expect(inside.some((one) => typeof one === 'object' && one !== null && keeps(one) === KEPT_MS)).toBe(true);
    } finally {
      names.forEach((name, n) => before[n] !== undefined && (process.env[name] = before[n]));
      (globalThis as unknown as Record<symbol, object | undefined>)[GLOBAL] = own;
    }
  });
});
