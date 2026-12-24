/** The system's proxy as the window says it: taken up at once, kept for a start with no window, given to commands; what the environment names by hand goes before it. */

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { layOver, personsEnvironment } from '@sccode/hands/shell';
import { systemProxies, useSystemProxy } from '@sccode/model/proxy';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { followSystem, systemEnvironment } from './systemproxy.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-proxy-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  useSystemProxy({});
  layOver((env) => env);
});

describe('the system\'s proxy', () => {
  it('holds at once, and at the next start before any window is there; readable by the person only', () => {
    const kept = join(root, 'proxy.json');
    followSystem({ kept, env: {} }).take({ '*': 'PROXY 127.0.0.1:7890', 'https://one.example': 'DIRECT' });
    expect(systemProxies()).toEqual(['http://127.0.0.1:7890']);
    if (process.platform !== 'win32') expect(statSync(kept).mode & 0o777).toBe(0o600);
    useSystemProxy({});
    followSystem({ kept, env: {} });
    expect(systemProxies()).toEqual(['http://127.0.0.1:7890']);
    // Turned off since: that is kept as well.
    followSystem({ kept, env: {} }).take({ '*': 'DIRECT' });
    expect(systemProxies()).toEqual([]);
    expect(JSON.parse(readFileSync(kept, 'utf8'))).toEqual({ '*': 'DIRECT' });
  });

  it('a file that is no answer, or an answer that is none, changes nothing', () => {
    const kept = join(root, 'broken.json');
    writeFileSync(kept, '{"*":');
    const network = followSystem({ kept, env: {} });
    network.take({ '*': 'PROXY 127.0.0.1:7890' });
    for (const none of [undefined, null, 'DIRECT', [], { '*': 7 }]) network.take(none);
    expect(systemProxies()).toEqual(['http://127.0.0.1:7890']);
  });

  it('one named by hand goes before it', () => {
    followSystem({ kept: join(root, 'hand.json'), env: { HTTPS_PROXY: 'http://127.0.0.1:1' } }).take({ '*': 'PROXY 127.0.0.1:7890' });
    expect(systemProxies()).toEqual([]);
  });

  it('is in the environment of what is run, unless the person\'s own names one', async () => {
    const network = followSystem({ kept: join(root, 'env.json'), env: {} });
    network.take({ '*': 'PROXY 127.0.0.1:7890', 'https://one.example': 'DIRECT', 'https://two.example': 'PROXY 127.0.0.1:7890' });
    const its = { HTTPS_PROXY: 'http://127.0.0.1:7890', HTTP_PROXY: 'http://127.0.0.1:7890', NO_PROXY: 'localhost,127.0.0.1,::1,one.example', NODE_USE_ENV_PROXY: '1' };
    expect(systemEnvironment({ PATH: '/bin' })).toEqual({ PATH: '/bin', ...its });
    expect(systemEnvironment({ https_proxy: 'http://127.0.0.1:1' })).toEqual({ https_proxy: 'http://127.0.0.1:1' });
    if (['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].every((name) => process.env[name] === undefined)) expect(await personsEnvironment()).toMatchObject(its);
    network.take({ '*': 'DIRECT' });
    expect(systemEnvironment({ PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });
});
