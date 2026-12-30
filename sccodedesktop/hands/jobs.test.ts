/** Background jobs across a restart: what a stopped sccode left is ended, told honestly, and never mistaken for another process. */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { Jobs, waitedFor, type JobView } from './jobs.ts';
import { killGroup } from './shell.ts';
import { posixShell, takeAway } from './testing.ts';

const made: string[] = [];
afterAll(() => takeAway(made));
const folder = (): string => {
  const files = mkdtempSync(join(tmpdir(), 'sccode-left-'));
  made.push(files);
  mkdirSync(join(files, 'jobs'));
  return files;
};
const left = (files: string, id: string, kept: Record<string, unknown>, output = ''): void => {
  writeFileSync(join(files, 'jobs', `${id}.txt`), output);
  writeFileSync(join(files, 'jobs', `${id}.json`), JSON.stringify({ id, command: 'serve', wake: false, bytes: 0, ...kept }));
};
const gone = async (pid: number): Promise<boolean> => {
  for (let tries = 0; tries < 300; tries += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((wait) => setTimeout(wait, 10));
  }
  return false;
};

const windows = process.platform === 'win32';
/** Whether `ps` may be run, which tells when a process began: some sandboxes refuse it, and then none is ended by its number. */
const tells = !windows && spawnSync('ps', ['-p', String(process.pid)], { stdio: 'ignore' }).status === 0;

describe('jobs a stopped sccode left', () => {
  it.skipIf(!tells)('one still running is ended with it; its output so far and how it ended are told (Windows does not say when a process began, so none is ended by its number)', async () => {
    const files = folder();
    const child = spawn('/bin/sh', ['-c', 'sleep 60'], { detached: true, stdio: 'ignore' });
    const now = new Date().toISOString();
    left(files, 'c2.1', { began: now, started: now, pid: child.pid }, 'listening on 5173\n');
    const jobs = new Jobs(files, killGroup);
    const [job] = jobs.list();
    expect(job).toMatchObject({ id: 'c2.1', tail: 'listening on 5173\n', bytes: 18, ended: { lost: 'ended', code: null } });
    expect(jobs.running()).toBe(0);
    expect(jobs.news('c2.1')).toBe(`Background job c2.1 ended when sccode stopped: serve\nIts output (18 bytes) is in ${join(files, 'jobs', 'c2.1.txt')}.\nIt ended with:\nlistening on 5173`);
    expect(await gone(child.pid!)).toBe(true);
    // Its end is kept: opened again, it is the same one.
    expect(new Jobs(files, killGroup).list()[0]?.ended?.at).toBe(job!.ended!.at);
  });

  it.runIf(windows)('Windows does not say when a process began: one is left alone, and that it may still run is what is told', async () => {
    const files = folder();
    const other = spawn(posixShell, ['-c', 'sleep 60'], { stdio: 'ignore' });
    const now = new Date().toISOString();
    left(files, 'c1.1', { began: now, started: now, pid: other.pid });
    expect(new Jobs(files, killGroup).list()[0]?.ended?.lost).toBe('unknown');
    await new Promise((wait) => setTimeout(wait, 200));
    expect(() => process.kill(other.pid!, 0)).not.toThrow();
    await killGroup(other, 'SIGKILL');
  });

  it.skipIf(windows)('a number another process was given since is left alone (on Windows every one is)', async () => {
    const files = folder();
    const other = spawn('/bin/sh', ['-c', 'sleep 60'], { detached: true, stdio: 'ignore' });
    left(files, 'c1.1', { began: '2026-12-01T08:00:00.000Z', started: '2026-12-01T08:00:00.000Z', pid: other.pid });
    expect(new Jobs(files, killGroup).list()[0]?.ended?.lost).toBe('ended');
    await new Promise((wait) => setTimeout(wait, 200));
    expect(() => process.kill(other.pid!, 0)).not.toThrow();
    killGroup(other, 'SIGKILL');
  });

  it('one that had a time of its own says when it would have been stopped; one from before that was kept has none', () => {
    const files = folder();
    const at = '2026-12-20T08:00:00.000Z';
    left(files, 'c1.1', { began: at, started: at, moved: 'time', wake: true, until: '2026-12-20T08:10:00.000Z' });
    left(files, 'c1.2', { began: at, started: at, moved: 'time', wake: true });
    const [one, older] = new Jobs(files, killGroup).list();
    expect(one).toMatchObject({ until: '2026-12-20T08:10:00.000Z', ended: { lost: windows ? 'unknown' : 'ended' } });
    expect(older).not.toHaveProperty('until');
  });

  it('listed by when they started, not by name; a file that is not one is passed over', () => {
    const files = folder();
    const at = (s: number): string => `2026-12-01T08:00:${String(s).padStart(2, '0')}.000Z`;
    const ended = { at: at(59), code: 0, signal: null };
    left(files, 'c10.1', { began: at(3), started: at(3), ended });
    left(files, 'c2.1', { began: at(1), started: at(1), ended });
    writeFileSync(join(files, 'jobs', 'c3.1.json'), '{"id":');
    expect(new Jobs(files, killGroup).list().map((job) => job.id)).toEqual(['c2.1', 'c10.1']);
  });

  it('what is told while it prints: at most a few times a second, and its end at once', async () => {
    const files = folder();
    const jobs = new Jobs(files, killGroup);
    const told: string[] = [];
    jobs.onJob((job) => told.push(`${job.tail}${job.ended === undefined ? '' : ' ended'}`));
    const child = spawn(posixShell, ['-c', 'sleep 5'], { detached: !windows, stdio: 'ignore' });
    const hook = jobs.adopt('c1.1', 'print', child, false);
    for (let n = 0; n < 50; n += 1) hook.take(`${String(n % 10)}`);
    expect(told).toEqual(['']);
    await new Promise((wait) => setTimeout(wait, 400));
    expect(told).toEqual(['', '0123456789'.repeat(5)]);
    hook.take('x');
    hook.end(0, null);
    expect(told.at(-1)).toBe(`${'0123456789'.repeat(5)}x ended`);
    await new Promise((wait) => setTimeout(wait, 400));
    expect(told).toHaveLength(3);
    killGroup(child, 'SIGKILL');
    expect(existsSync(join(files, 'jobs', 'c1.1.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(files, 'jobs', 'c1.1.json'), 'utf8'))).toMatchObject({ id: 'c1.1', ended: { code: 0 } });
  });
});

it('waited for is what ends and begins a turn then: not a command that may be a server, nor one that has ended', () => {
  const job = (more: Partial<JobView>): JobView => ({ id: 'c1.1', command: 'x', began: '', started: '', output: '', bytes: 0, tail: '', wake: true, ...more });
  const until = '2026-12-20T08:10:00.000Z';
  expect([job({}), job({ moved: 'heard' }), job({ moved: 'heard', until }), job({ moved: 'time', until })].map(waitedFor)).toEqual([true, true, true, true]);
  expect([job({ wake: false }), job({ moved: 'time' }), job({ moved: 'person' }), job({ moved: 'left', wake: false }), job({ moved: 'time', until, ended: { at: '', code: 0, signal: null } })].map(waitedFor)).toEqual([false, false, false, false, false]);
});
