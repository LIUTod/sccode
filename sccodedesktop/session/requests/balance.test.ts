/** A face asks for what is left by a connection's name; the key stays with the host. */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, expect, it } from 'vitest';

import { openHost } from '../host.ts';
import type { Request } from '../protocol.ts';
import { posixShell } from '../testing.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-balance-'));
const asked: string[] = [];
const host = openHost(
  {
    home: join(root, '.sccode'),
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    fetchJson: async (url, headers) => {
      asked.push(`${url} ${headers['authorization'] ?? ''}`);
      return { balance_infos: [{ currency: 'CNY', total_balance: '110.00' }] };
    },
    shell: posixShell,
    env: process.env,
    timeZone: 'UTC',
    scheduleEveryMs: 0,
  },
  () => undefined,
);
afterAll(async () => {
  await host.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const ask = (request: object) => host.handle({ id: 1, ...request } as Request);

it('by the connection’s name; a name that is not there, or another service, asks no one', async () => {
  await ask({ kind: 'connections', change: { put: 'deep', settings: { protocol: 'openai', model: 'm', baseUrl: 'https://api.deepseek.com/v1' }, key: 'sk-secret-one' } });
  await ask({ kind: 'connections', change: { put: 'other', settings: { protocol: 'openai', model: 'm', baseUrl: 'https://x.example/v1' }, key: 'sk-secret-two' } });
  const answer = await ask({ kind: 'balance', name: 'deep' });
  expect(answer).toMatchObject({ ok: true, balance: { money: [{ currency: 'CNY', amount: 110 }] } });
  expect(JSON.stringify(answer)).not.toContain('sk-secret');
  for (const name of ['other', 'gone', 'constructor']) expect(await ask({ kind: 'balance', name })).toMatchObject({ ok: true, balance: { money: [] } });
  expect(asked).toEqual(['https://api.deepseek.com/user/balance Bearer sk-secret-one']);
});
