/** Folders beside the project, through the protocol: added, taken away, told to every face; the next session begins with them. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { hashOf, real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { openHost, type Host } from '../host.ts';
import type { Notice, Request } from '../protocol.ts';
import { posixShell } from '../testing.ts';
import type { FolderNow } from './folders.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

async function setup(): Promise<{ at: (name: string) => string; ask: <R = Record<string, unknown>>(request: Record<string, unknown>) => Promise<R>; open: (where: Record<string, unknown>) => Promise<{ session: string; folders?: readonly FolderNow[] }>; notices: Notice[]; again: () => Promise<void>; holding: (until: Promise<void> | undefined) => void; root: string }> {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-ask-folders-')));
  made.push(root);
  const at = (name: string): string => (mkdirSync(join(root, name), { recursive: true }), join(root, name));
  const notices: Notice[] = [];
  let hold: Promise<void> | undefined;
  const model: Model = { ask: async () => (await hold, done) };
  const start = (): Host => {
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    return host;
  };
  let host = start();
  let id = 0;
  const ask = async <R = Record<string, unknown>>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const again = async (): Promise<void> => {
    await host.close();
    host = start();
  };
  return { root, at, ask, open: (where) => ask({ kind: 'open', ...where }), notices, again, holding: (until) => void (hold = until) };
}

describe('folders beside the project', () => {
  it('added and taken away, told to every face at once; opening the session says them', async () => {
    const { root, at, ask, open, notices } = await setup();
    const [project, api] = [at('web'), at('api')];
    const { session, folders } = await open({ project });
    expect(folders).toBeUndefined();
    expect(await ask({ kind: 'folders', session })).toMatchObject({ ok: true, folders: [] });
    expect(await ask({ kind: 'folders', session, add: api })).toMatchObject({ ok: true, folders: [{ path: api }] });
    expect(notices.filter((notice) => notice.notice === 'folders')).toEqual([{ notice: 'folders', session, folders: [{ path: api }] }]);
    expect(await ask({ kind: 'folders', session, add: join(root, 'nowhere') })).toMatchObject({ ok: true, folders: [{ path: api }], notAdded: 'missing' });
    expect(await open({ session })).toMatchObject({ folders: [{ path: api }] });
    expect(await ask({ kind: 'folders', session, remove: api })).toMatchObject({ folders: [] });
  });

  it('the next session in the project begins with those last said in it, until they are taken away', async () => {
    const { at, ask, open, again } = await setup();
    const [project, api, docs] = [at('web'), at('api'), at('docs')];
    const first = await open({ project });
    await ask({ kind: 'folders', session: first.session, add: api });
    const second = await open({ project });
    expect(second.folders).toEqual([{ path: api }]);
    // Said last in the first of them, though the second is newer.
    await ask({ kind: 'folders', session: first.session, add: docs });
    await again();
    const third = await open({ project });
    expect(third.folders).toEqual([{ path: api }, { path: docs }]);
    expect((await open({ project: docs })).folders).toBeUndefined();
    await ask({ kind: 'folders', session: third.session, remove: api });
    await ask({ kind: 'folders', session: third.session, remove: docs });
    expect((await open({ project })).folders).toBeUndefined();
    expect((await open({ session: first.session })).folders).toHaveLength(2);
  });

  it('a session at work in a folder beside its project hears of what the person changes there, and holds the acts that change its files', async () => {
    const { at, ask, open, holding } = await setup();
    const [project, api] = [at('web'), at('api')];
    writeFileSync(join(api, 'b.txt'), '1\n');
    const { session } = await open({ project });
    const other = await open({ project: api });
    await ask({ kind: 'folders', session, add: api });
    let go!: () => void;
    holding(new Promise((then) => (go = then)));
    await ask({ kind: 'send', session, text: 'go' });
    expect(await ask({ kind: 'save-file', session: other.session, path: 'b.txt', text: '2', was: hashOf(Buffer.from('1\n')) })).toMatchObject({ ok: true, edited: { hash: expect.any(String) as unknown } });
    const { lines } = await ask<{ lines: readonly { kind: string; changed?: readonly { path: string }[] }[] }>({ kind: 'open', session });
    expect(lines.filter((line) => line.kind === 'edit').map((line) => line.changed![0]!.path)).toEqual([join(api, 'b.txt')]);
    expect(await ask({ kind: 'repository-do', project: api, act: { what: 'move', branch: 'x' } })).toMatchObject({ did: { ok: false, why: 'running' } });
    go();
    holding(undefined);
  });

  it('the run of a schedule in the project has them', async () => {
    const { root, at, ask, open } = await setup();
    const [project, api] = [at('web'), at('api')];
    const { session } = await open({ project });
    await ask({ kind: 'folders', session, add: api });
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Look.', project, every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    expect(readFileSync(join(root, '.sccode/sessions', ran, 'records.jsonl'), 'utf8')).toContain(`"what":"folders","to":${JSON.stringify([api])},"by":"app"`);
  });
});
