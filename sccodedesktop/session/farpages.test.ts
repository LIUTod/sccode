import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from '@sccode/home/store';
import { useSystemProxy } from '@sccode/model/proxy';

import { farPages } from './farpages.ts';
import { proxyFor } from './systemproxy.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-farpages-'));
afterAll(() => {
  useSystemProxy({});
  rmSync(root, { recursive: true, force: true });
});

describe('the pages of a project on a server', () => {
  it('keep their sign-ins apart for each server, within the browser\'s own folder', () => {
    const home = openHome(join(root, '.sccode'), 'seed');
    const ports = { join: () => undefined, failed: () => undefined, whyNot: async () => undefined };
    const of = (server: string, added: string): string => farPages({ home, place: { server, added, to: `deploy@${server}` }, ports, names: () => [server] }).profile;
    expect(of('web-1', 'a')).toBe(of('web-1', 'a'));
    expect(new Set([of('web-1', 'a'), of('web-1', 'b'), of('web-2', 'a')]).size).toBe(3);
    expect(of('web-1', 'a').startsWith(join(home.root, 'browser', 'servers'))).toBe(true);
  });
});

describe('the proxy an address goes through', () => {
  it('is the one the environment names, but for what it leaves out', () => {
    const env = { HTTPS_PROXY: 'http://proxy.example:8080', NO_PROXY: 'localhost, .corp.example,10.0.0.5:8080 *.lan' };
    expect(proxyFor('https://docs.example', env)).toBe('http://proxy.example:8080');
    expect(['https://corp.example', 'https://a.corp.example', 'http://10.0.0.5:8080', 'http://nas.lan'].map((one) => proxyFor(one, env))).toEqual([undefined, undefined, undefined, undefined]);
    expect(['https://notcorp.example', 'http://10.0.0.5', 'http://110.0.0.5:8080'].map((one) => proxyFor(one, env))).toEqual(Array(3).fill('http://proxy.example:8080'));
    expect(proxyFor('https://docs.example', { http_proxy: 'proxy.example:8080', NO_PROXY: '' })).toBe('http://proxy.example:8080');
    expect(proxyFor('https://docs.example', { http_proxy: 'proxy.example:8080', NO_PROXY: '*' })).toBeUndefined();
  });
  it('is the system\'s where it names none, a SOCKS one too', () => {
    useSystemProxy({ '*': 'PROXY 127.0.0.1:7890', 'https://api.example': 'DIRECT' });
    expect([proxyFor('https://docs.example', {}), proxyFor('https://api.example', {})]).toEqual(['http://127.0.0.1:7890', undefined]);
    useSystemProxy({ '*': 'SOCKS5 127.0.0.1:1080' });
    expect(proxyFor('https://docs.example', {})).toBe('socks5://127.0.0.1:1080');
    useSystemProxy({ '*': 'DIRECT' });
    expect(proxyFor('https://docs.example', {})).toBeUndefined();
  });
});
