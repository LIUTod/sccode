/** Reading a conversation where it was brought in: the host's part. What the document holds is `import/said.test.ts`. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { openWriter } from '@sccode/home/store';

import { openHost, type Host } from '../host.ts';
import { markdown, type Said } from '../import/said.ts';
import { importConversation } from '../importing.ts';
import { posixShell } from '../testing.ts';

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const made: string[] = [];
const hosts: Host[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close();
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it('a conversation brought in is read a part at a time, open or not; another session has none', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-import-read-'));
  made.push(root);
  const project = join(root, 'shop');
  mkdirSync(project);
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => undefined);
  hosts.push(host);
  const said: Said[] = Array.from({ length: 3000 }, (_, n) => [{ who: 'person' as const, text: `第 ${String(n)} 个问题` }, { who: 'agent' as const, text: '改好了，'.repeat(30) }]).flat();
  const session = importConversation(host.home, { from: 'scream-code', title: '购物车', project, at: '2026-11-30T02:00:00.000Z', markdown: markdown({ from: 'scream-code', title: '购物车', project }, said) });

  const read: Said[] = [];
  let parts = 0;
  for (let from: number | undefined = 0; from !== undefined; parts += 1) {
    const answer = (await host.handle({ id: 1, kind: 'import-read', session, from })) as unknown as { ok: boolean; said: Said[]; onward?: number };
    expect(answer.ok).toBe(true);
    read.push(...answer.said);
    from = answer.onward;
  }
  expect(parts).toBeGreaterThan(1);
  expect(read).toEqual(said);

  // Its place in the lists says what it was, whatever is said in it later.
  const listed = (await host.handle({ id: 2, kind: 'sessions' })) as unknown as { sessions: { id: string; from?: unknown }[] };
  expect(listed.sessions.find((one) => one.id === session)?.from).toEqual({ imported: 'scream-code', title: '购物车', at: '2026-11-30T02:00:00.000Z' });

  const other = '20261222T000000Z-0000';
  openWriter(host.home, other, { kind: 'session', at: '2026-12-22T00:00:00.000Z', format: 1, id: other, project, app: 'test', parent: null, from: null }).close();
  expect(await host.handle({ id: 4, kind: 'import-read', session: other, from: 0 })).toMatchObject({ ok: false, error: `${other} was not brought in from elsewhere` });
  expect(await host.handle({ id: 5, kind: 'import-read', session: '20260101T000000Z-0000', from: 0 })).toMatchObject({ ok: false });
});
