/** Who holds a lock: a process on this computer, told apart from one that got its number later by when it started. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { holderGone, nameThisProcess, pipesOf, startedAt, thisProcess } from './holder.ts';

/** A process number that is not running (well above any real one). */
const DEAD = 2 ** 22 + 12345;

describe('a lock\'s holder', () => {
  it('when a process started: this one\'s, the same each time asked; none for a number nothing has', () => {
    const first = startedAt(process.pid);
    // Not told on Windows yet, nor where ps may not run (a command sandbox): then a lock that looks held counts as held.
    if (first === undefined) {
      expect(holderGone({ pid: process.pid, started: '2001-01-01T00:00:00.000Z' })).toBe(false);
      return;
    }
    expect(startedAt(process.pid)).toBe(first);
    expect(Math.abs(first! - (Date.now() - process.uptime() * 1000))).toBeLessThan(60_000);
    expect(startedAt(DEAD)).toBeUndefined();
  });

  it('reads what ps prints; nothing when ps fails or prints nothing; never asks on Windows', () => {
    expect(startedAt(42, 'darwin', () => ' Tue Dec 22 10:00:00 2026\n')).toBe(Date.UTC(2026, 11, 22, 10, 0, 0));
    expect(startedAt(42, 'linux', () => 'Tue Dec 22 10:00:00 2026\n')).toBe(Date.UTC(2026, 11, 22, 10, 0, 0));
    expect(startedAt(42, 'darwin', () => '')).toBeUndefined();
    expect(
      startedAt(42, 'darwin', () => {
        throw new Error('ps: exit 1');
      }),
    ).toBeUndefined();
    expect(startedAt(42, 'win32', () => 'Tue Dec 22 10:00:00 2026')).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('a start is the same time in whatever zone the computer is now: a journey does not make a holder another program', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-holder-'));
    // `ps` prints the time of the zone it is run in; this process keeps the zone it began in.
    writeFileSync(join(dir, 'ps'), '#!/bin/sh\nif [ "$TZ" = UTC ]; then echo "Tue Dec 22 10:00:00 2026"; else echo "Wed Dec 23 00:00:00 2026"; fi\n', { mode: 0o755 });
    vi.stubEnv('PATH', `${dir}:/usr/bin:/bin`);
    try {
      expect(startedAt(42)).toBe(Date.UTC(2026, 11, 22, 10, 0, 0));
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gone: its number is free, or another program has it now; unsure counts as alive', () => {
    const me = thisProcess();
    expect(me.token).toMatch(/^[0-9a-f]{16}$/);
    expect(holderGone(me)).toBe(false);
    expect(holderGone({ pid: DEAD, started: me.started })).toBe(true);
    // The number is this process's, but whoever wrote the lock started in 2001: someone else had the number then.
    expect(holderGone({ pid: process.pid, started: '2001-01-01T00:00:00.000Z' }, () => Date.parse(me.started ?? '2026-12-22T00:00:00Z'))).toBe(true);
    // An older lock with no start written, or a start that cannot be told here: alive.
    expect(holderGone({ pid: process.pid })).toBe(false);
    expect(holderGone({ pid: process.pid, started: '2001-01-01T00:00:00.000Z' }, () => undefined)).toBe(false);
    expect(holderGone({})).toBe(true);
  });

  it('on Windows a process is known by a pipe that is there as long as it is: another program with its number is not taken for it', async () => {
    const pipe = 'sccode-alive-0123456789abcdef';
    const its = { pid: process.pid, pipe };
    expect(holderGone(its, () => undefined, () => new Set(['lsass', pipe]))).toBe(false);
    expect(holderGone(its, () => undefined, () => new Set(['lsass']))).toBe(true);
    // The list cannot be had: alive. So is one whose lock names no pipe, as before.
    expect(holderGone(its, () => undefined, () => undefined)).toBe(false);
    expect(holderGone({ pid: process.pid }, () => undefined, () => new Set(['lsass']))).toBe(false);
    // Its number is free: gone, whatever the list says.
    expect(holderGone({ pid: DEAD, pipe }, () => undefined, () => undefined)).toBe(true);
    // A list that is empty, or without this process's own pipe, is not one to go by.
    expect(pipesOf(() => ['lsass', pipe], pipe)).toEqual(new Set(['lsass', pipe]));
    for (const wrong of [() => [], () => ['lsass'], (): string[] => { throw new Error('not here'); }]) expect(pipesOf(wrong, pipe)).toBeUndefined();
  });

  it('names the pipe in the lock only where there is one, and only once it listens', async () => {
    const opened: string[] = [];
    await nameThisProcess('darwin', async (path) => void opened.push(path));
    expect(opened).toEqual([]);
    await nameThisProcess('win32', () => Promise.reject(new Error('not allowed')));
    expect(thisProcess()).not.toHaveProperty('pipe');
    await nameThisProcess('win32', async (path) => void opened.push(path));
    const { pipe } = thisProcess();
    expect(pipe).toMatch(/^sccode-alive-[0-9a-f]{32}$/);
    expect(opened).toEqual([`\\\\.\\pipe\\${pipe!}`]);
    // Once for each process.
    await nameThisProcess('win32', async (path) => void opened.push(path));
    expect(opened).toHaveLength(1);
    expect(thisProcess().pipe).toBe(pipe);
  });
});
