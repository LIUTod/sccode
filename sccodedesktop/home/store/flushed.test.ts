/** What a person set is on the disk before its name is put in place: the power going then leaves the old words or the new, never none. */

import * as disk from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, expect, it, vi } from 'vitest';

import { openHome } from './home.ts';
import { changeModels } from './models.ts';
import { addRule } from './rules.ts';
import { addSchedule } from './schedules.ts';
import { approveServices } from './services.ts';
import { changeSettings } from './settings.ts';
import { keepSession } from './shelf.ts';

vi.mock('node:fs', async (original) => {
  const real = await original<typeof disk>();
  return { ...real, writeFileSync: vi.fn(real.writeFileSync) };
});

const root = mkdtempSync(join(tmpdir(), 'sccode-flushed-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.each<[string, (home: ReturnType<typeof openHome>) => unknown]>([
  ['models', (home) => changeModels(home, () => undefined)],
  ['settings', (home) => changeSettings(home, { memory: { keep: false } })],
  ['schedules', (home) => addSchedule(home, { title: 'a', prompt: 'b', project: root, every: { kind: 'day', at: '09:00' }, on: true } as unknown as Parameters<typeof addSchedule>[1], new Date())],
  ['rules', (home) => addRule(home, { allow: 'run', command: 'git push', at: '2026-12-26T10:00:00.000Z' })],
  ['shelf', (home) => keepSession(home, 's', { pinned: '2026-12-26T10:00:00.000Z' })],
  ['project-services', (home) => approveServices(home, { path: join(root, '.mcp.json'), hash: 'h', servers: {} } as unknown as Parameters<typeof approveServices>[1], true, new Date())],
])('%s', (_, change) => {
  const home = openHome(join(root, '.sccode'), '');
  const wrote = vi.mocked(disk.writeFileSync);
  wrote.mockClear();
  change(home);
  const partial = wrote.mock.calls.filter(([path]) => String(path).endsWith('.partial'));
  expect(partial.map(([, , how]) => how)).toEqual([{ flush: true }]);
});
