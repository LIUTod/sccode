/** One session whose record cannot be read (another account's permissions, a failing disk, a program that holds it): everything else goes on. */

import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact } from '@sccode/home/format';
import { noteRun, openHome, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';

import { openHost, type Host } from './host.ts';
import type { Request } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const undo: (() => unknown)[] = [];
afterAll(async () => {
  for (const one of undo.toReversed()) await one();
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const [BEFORE, BAD, AFTER] = ['20261201T000000Z-0001', '20261202T000000Z-0002', '20261203T000000Z-0003'] as const;

/** Three sessions of today, one of which a schedule began. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-unreadable-'));
  undo.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const project = join(root, 'project');
  mkdirSync(project);
  const home = openHome(join(root, '.sccode'), '');
  const at = new Date().toISOString();
  for (const id of [BEFORE, BAD, AFTER]) {
    mkdirSync(sessionFolder(home, id).files, { recursive: true });
    const facts = [
      { kind: 'session', at, format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'turn-start', at, n: 1, after: 0, by: 'person' },
      { kind: 'said', at, who: 'person', text: `hello from ${id}` },
      { kind: 'turn-end', at, n: 1, reason: 'done' },
    ] as Fact[];
    writeFileSync(sessionFolder(home, id).records, facts.map(writeLine).join(''));
  }
  noteRun(home, { schedule: 's', at, due: at, session: BAD });
  let number = 0;
  const hosted = (): { host: Host; ask: (request: Record<string, unknown>) => Promise<Record<string, unknown>> } => {
    const host = openHost({ home: home.root, confinement: notShutIn, connect: () => ({ model: { ask: async () => ({ said: [{ type: 'text', text: 'ok' }], calls: [], cost: {}, finish: 'end' }) } }), shell: posixShell, env: process.env, timeZone: 'UTC' }, () => {});
    undo.push(() => host.close());
    return { host, ask: async (request) => (await host.handle({ id: (number += 1), ...request } as Request)) as unknown as Record<string, unknown> };
  };
  const { records } = sessionFolder(home, BAD);
  const ways = {
    // Where it is not the owner's to read. Windows knows no such mode, and one who may do anything reads it all the same.
    permission: () => (chmodSync(records, 0o000), undo.push(() => chmodSync(records, 0o600))),
    // What is there cannot be read, on any system: no file at all.
    reading: () => (renameSync(records, `${records}.was`), mkdirSync(records)),
  };
  return { project, hosted, ways };
}
const idsIn = (answer: Record<string, unknown>): string[] => (answer['sessions'] as { id: string }[]).map((one) => one.id).sort();

const WAYS = [...(process.platform === 'win32' || process.getuid?.() === 0 ? [] : (['permission'] as const)), 'reading' as const];
describe.each(WAYS)('a record that cannot be read (%s)', (way) => {
  it.each(['sessions', 'projects', 'report', 'usage', 'schedules', 'growth'])('what is asked over all of them is answered: %s', async (kind) => {
    const { hosted, ways } = setup();
    ways[way]();
    const answer = await hosted().ask({ kind, ...(kind === 'report' ? { since: '2026-01-01T00:00:00.000Z' } : {}) });
    expect([answer['ok'], answer['error']]).toEqual([true, undefined]);
    if (kind === 'sessions') expect(idsIn(answer)).toEqual([BEFORE, AFTER]);
  });

  it('it is still in the list once it has been read, and opened it says why it cannot be', async () => {
    const { hosted, ways } = setup();
    const { ask } = hosted();
    expect(idsIn(await ask({ kind: 'sessions' }))).toEqual([BEFORE, BAD, AFTER]);
    ways[way]();
    expect(idsIn(await ask({ kind: 'sessions' }))).toEqual([BEFORE, BAD, AFTER]);
    expect((await ask({ kind: 'report', since: '2026-01-01T00:00:00.000Z' }))['ok']).toBe(true);
    const opened = await ask({ kind: 'open', session: BAD });
    expect([opened['ok'], opened['error']]).toEqual([false, expect.stringMatching(/EACCES|EISDIR|EPERM/)]);
  });

  it('others are opened, a new one begins, and what stopped is taken up', async () => {
    const { project, hosted, ways } = setup();
    ways[way]();
    const { host, ask } = hosted();
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } } });
    expect(host.carryOn()).toEqual([]);
    expect((await ask({ kind: 'open', session: AFTER }))['error']).toBeUndefined();
    expect((await ask({ kind: 'open', project }))['error']).toBeUndefined();
  });

  it('what was said in the others is found', async () => {
    const { hosted, ways } = setup();
    ways[way]();
    const { ask } = hosted();
    let last: Record<string, unknown> = {};
    await until(async () => ((last = await ask({ kind: 'search', query: 'hello' }))['hits'] as unknown[] | undefined)?.length === 2);
    expect([last['problem'], (last['hits'] as { session: string }[]).map((one) => one.session).sort()]).toEqual([undefined, [BEFORE, AFTER]]);
  });
});
