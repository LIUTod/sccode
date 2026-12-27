/** Where the system's list of processes cannot be had (`ps` is not there, or may not be started). */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { patience } from '../../limits.ts';
import { real } from '../lock/places.ts';
import { personsStart, terminalEnvironment } from './shells.ts';
import { Terminals } from './terminals.ts';

vi.mock('node:child_process', async (original) => ({
  ...(await original<object>()),
  // As the system refuses it: thrown at the call, not told later.
  execFile: () => {
    throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' });
  },
}));

const SHELL = existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
const table = new Terminals();
const cwd = real(mkdtempSync(join(tmpdir(), 'sccode-unasked-')));
afterEach(async () => {
  await table.closeAll();
  rmSync(cwd, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')('a terminal goes on, says what is in front by its name, and closes (on Windows nothing is asked)', async () => {
  const env = { ...terminalEnvironment({ PATH: process.env['PATH'], HOME: cwd, LANG: 'en_US.UTF-8' }), PS1: '$ ' };
  const one = table.open({ project: cwd, cwd, by: 'person', shell: SHELL, start: { argv: personsStart(SHELL, process.platform, true).argv, env }, confined: false, cols: 80, rows: 24 });
  one.type('cat\r');
  expect(await one.settled({ until: () => one.front !== undefined, maxMs: patience(25_000, 4000) })).toBe('until');
  expect(one.front).toBe('cat');
  one.type('here\r');
  expect(await one.settled({ until: () => one.screen.text().join('\n').includes('here\nhere'), maxMs: patience(25_000, 4000) })).toBe('until');
  one.type('\u0004');
  expect(await one.settled({ until: () => !one.busy, maxMs: patience(25_000, 4000) })).toBe('until');
  await table.close(one.id, 'person');
  expect(table.list(cwd)).toEqual([]);
});
