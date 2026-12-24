/** Ending what a command started: on Windows found through what the system and Git's bash each know of it. */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { belonging, groupOf, listedIn, noteGroup, steps } from './ending.ts';
import { posixShell, takeAway } from './testing.ts';

const made: string[] = [];
afterAll(() => takeAway(made));

/**
 * As Git's bash lists them: the person's own bash with sccode started from it (7000), and a command's: its shell, a
 * program that shell runs, one that program runs, and one the shell left behind; then another command's.
 */
const PRINTED = `      PID    PPID    PGID     WINPID   TTY         UID    STIME COMMAND
      900       1     900       6900  pty0      197609 08:30:01 /usr/bin/bash
      901     900     901       7000  pty0      197609 08:31:12 /c/Program Files/nodejs/node
     1200       1    1200       7100  ?         197609 08:32:11 /usr/bin/bash
     1201    1200    1200       7201  ?         197609 08:32:11 /usr/bin/make
S    1202    1201    1200       7202  ?         197609 08:32:12 /usr/bin/sleep
     1203    1202    1203       7203  ?         197609 08:32:12 /usr/bin/sleep
     1300       1    1300       7300  ?         197609 08:32:40 /usr/bin/bash
     1301    1300    1300       7301  ?         197609 08:32:40 /usr/bin/sleep
`;
const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';

describe('which processes belong to a command', () => {
  it('those of its shell’s group and those they started, whatever Windows knows of them; none of another’s, nor sccode', () => {
    const all = listedIn(PRINTED);
    expect(all).toHaveLength(8);
    expect(all[4]).toEqual({ pid: 1202, parent: 1201, group: 1200, windows: 7202 });
    const numbers = (ended: readonly number[], groups: readonly number[]): number[] => belonging(all, new Set(ended), groups, 7000).map((one) => one.windows);
    expect(numbers([7050, 7100], [])).toEqual([7100, 7201, 7202, 7203]);
    // The shell has ended: known by its group alone.
    expect(numbers([], [1300])).toEqual([7300, 7301]);
    expect(numbers([7050], [])).toEqual([]);
    expect(numbers([7000], [901])).toEqual([]);
  });

  /** What is run, each step given what `prints` says of it. */
  function ran(trees: readonly number[], groups: readonly number[], bash: string | undefined, prints: (program: string) => string): string[] {
    const work = steps(trees, groups, bash, 7000);
    const out: string[] = [];
    for (let step = work.next(''); step.done !== true; ) {
      const [program, args] = step.value;
      out.push([program.replace(/^.*\\/, ''), ...args].join(' '));
      step = work.next(prints(program));
    }
    return out;
  }

  it('the tree Windows knows is ended first, then what is left of the groups it was in; in any language of the system', () => {
    for (const said of [
      'SUCCESS: The process with PID 7100 (child process of PID 7050) has been terminated.\r\nSUCCESS: The process with PID 7050 (child process of PID 7000) has been terminated.\r\n',
      '\xb3\xc9\xb9\xa6: \xd2\xd1\xd6\xd5\xd6\xb9 PID 7100 (\xca\xf4\xd3\xda PID 7050 \xd7\xd3\xbd\xf8\xb3\xcc)\xb5\xc4\xbd\xf8\xb3\xcc\xa1\xa3\r\n\xb3\xc9\xb9\xa6: PID 7050 (PID 7000)\r\n',
    ])
      expect(ran([7050], [], BASH, (program) => (program.endsWith('ps.exe') ? PRINTED : said))).toEqual(['ps.exe', 'taskkill.exe /T /F /PID 7050', 'taskkill.exe /T /F /PID 7201 /PID 7202 /PID 7203']);
    // Nothing of Git's bash in it, or no such bash: the tree alone.
    expect(ran([7050], [], BASH, (program) => (program.endsWith('ps.exe') ? PRINTED : 'PID 7050 (PID 7000)'))).toEqual(['ps.exe', 'taskkill.exe /T /F /PID 7050']);
    expect(ran([7050], [1300], undefined, () => '')).toEqual(['taskkill.exe /T /F /PID 7050']);
    // The shell is gone, and only its group is known.
    expect(ran([], [1300], BASH, () => PRINTED)).toEqual(['ps.exe', 'taskkill.exe /T /F /PID 7300 /PID 7301']);
  });

  it('its `ps` is the one of that bash, in the folder its programs are in', () => {
    const first = (bash: string): string | undefined => (steps([1], [], bash, 7000).next('').value ?? [undefined])[0];
    expect(first(BASH)).toBe('C:\\Program Files\\Git\\usr\\bin\\ps.exe');
    expect(first('D:\\msys64\\usr\\bin\\bash.exe')).toBe('D:\\msys64\\usr\\bin\\ps.exe');
  });
});

const bash = process.platform === 'win32' ? posixShell : ['/bin/bash', '/usr/bin/bash'].find((path) => existsSync(path));

describe.skipIf(bash === undefined)('a bash says which group it is in', () => {
  const run = async (command: string, env: Readonly<Record<string, string | undefined>>): Promise<{ readonly out: string; readonly group: number | undefined }> => {
    const noted = noteGroup(bash!, env, 'win32');
    const child = spawn(bash!, ['-c', command], { env: noted.env, stdio: ['ignore', 'pipe', 'pipe'] });
    noted.of(child);
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (out += chunk.toString()));
    await new Promise((done) => child.on('close', done));
    return { out: out.replaceAll('\r', ''), group: groupOf(child) };
  };

  it('before its command, which sees nothing of it: not in its output, its environment or its exit code', async () => {
    const { out, group } = await run('echo "$? $$"; env | grep -c "SCCODE_\\|BASH_ENV"', process.env);
    expect(out).toBe(`0 ${String(group)}\n0\n`);
    expect(group).toBeGreaterThan(1);
  });

  it('a file the person has every bash read is read as before, by this one and those it starts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-ending-'));
    made.push(dir);
    const theirs = join(dir, 'theirs').replaceAll('\\', '/');
    writeFileSync(theirs, 'THEIRS=read-$$\n');
    const { out, group } = await run(`echo "$THEIRS $BASH_ENV"; "$BASH" -c 'echo "\${THEIRS%-*}"'`, { ...process.env, BASH_ENV: theirs });
    expect(out).toBe(`read-${String(group)} ${theirs}\nread\n`);
    // One that is not there is passed over.
    expect((await run('echo done', { ...process.env, BASH_ENV: join(dir, 'none') })).out).toBe('done\n');
  });

  it('only a bash on Windows is asked; one that never started is in none', () => {
    expect(noteGroup('/bin/bash', { A: '1' }, 'darwin').env).toEqual({ A: '1' });
    expect(noteGroup('powershell.exe', { A: '1' }, 'win32').env).toEqual({ A: '1' });
    expect(groupOf(spawn(process.execPath, ['-e', '']))).toBeUndefined();
    expect(spawnSync(bash!, ['-c', 'echo ok'], { env: noteGroup(bash!, process.env, 'win32').env, encoding: 'utf8' }).stdout).toBe('ok\n');
  });
});
