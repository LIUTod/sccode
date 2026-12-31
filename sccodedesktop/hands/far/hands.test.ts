/** The hands for files and commands of a project that lies on a server: the same as for one of this computer. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { homeAt, thereOf } from '@sccode/home/store';
import type { HandContext } from '@sccode/kernel';

import { fileHands, ownDisk } from '../files.ts';
import type { Asking, Lock, Mode } from '../lock/lock.ts';
import { lockOf } from '../lock/lock.ts';
import { inside, placesFor, real } from '../lock/places.ts';
import { shellHand } from '../shell.ts';
import { farDisk } from './disk.ts';
import { canBeFar, madeUpMachine, madeUpPlace } from './testing.ts';

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));

function setup(options: { readonly mode?: Mode; readonly yes?: boolean } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-farhands-')));
  const home = homeAt(join(base, 'home'));
  mkdirSync(home.root);
  const far = madeUpMachine();
  const place = madeUpPlace(home, far);
  const files = join(home.root, 'sessions', 's1', 'files');
  mkdirSync(files, { recursive: true });
  const asked: Asking[] = [];
  const lock: Lock = lockOf({
    places: placesFor({ project: place.project, home: home.root, far: place.root }),
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    mode: () => options.mode ?? 'ask',
    ask: async (question) => (asked.push(question), options.yes ?? false),
  });
  const own = ownDisk({ lock, project: place.project });
  const hands = fileHands({ lock, project: place.project, files, disk: farDisk(far.machine, place, own, (path) => inside(real(path), home.root)) });
  const shell = shellHand({ lock, project: place.project, files, linger: 200, far: { machine: far.machine, folder: far.folder } });
  closing.push(() => (shell.close(), far.machine.close(), rmSync(base, { recursive: true, force: true, maxRetries: 3 })));
  return { ...hands, shell, far, place, files, asked, home };
}
const context = (signal = new AbortController().signal): HandContext & { readonly said: string[] } => {
  const said: string[] = [];
  return { signal, call: 'c1.1', gate: async () => undefined, live: (text) => void said.push(text), said };
};

describe.skipIf(!canBeFar)('files of a project on a server', () => {
  test('are read, written and changed there, by the paths they have there', async () => {
    const { read, write, edit, far, place, files } = setup();
    writeFileSync(join(far.folder, 'a.txt'), 'one\r\ntwo\r\n');
    chmodSync(join(far.folder, 'a.txt'), 0o640);
    expect(await read.run({ path: 'a.txt' }, context())).toEqual({ ok: true, text: '     1\tone\n     2\ttwo' });
    expect((await read.run({ path: '.' }, context())).text).toBe(`${far.folder} is a folder with 1 entries:\na.txt`);
    const made = await write.run({ path: 'src/new/b.ts', content: 'let b;\n' }, context());
    expect(made).toMatchObject({ ok: true, text: 'Created src/new/b.ts (1 line).' });
    expect(readFileSync(join(far.folder, 'src/new/b.ts'), 'utf8')).toBe('let b;\n');
    const changed = await edit.run({ path: join(far.folder, 'a.txt'), old_string: 'two', new_string: 'three' }, context());
    expect(changed).toMatchObject({ ok: true, text: 'Edited a.txt:\n     1\tone\n     2\tthree' });
    expect(readFileSync(join(far.folder, 'a.txt'), 'utf8')).toBe('one\r\nthree\r\n');
    expect(statSync(join(far.folder, 'a.txt')).mode & 0o777).toBe(0o640);
    // The record knows it by the path that stands for it; what an undo needs is kept here.
    const [change] = changed.changed!;
    expect(change!.path).toBe(join(place.project, 'a.txt'));
    expect(thereOf(place, change!.path)).toBe(join(far.folder, 'a.txt'));
    expect(readFileSync(join(files, '..', change!.before!), 'utf8')).toBe('one\r\ntwo\r\n');
    // Nothing of it lies here, and nothing was left beside it there.
    expect(readdirSync(place.project)).toEqual([]);
    expect(readdirSync(far.folder).sort()).toEqual(['a.txt', 'src']);
    // One channel for all of it.
    expect(far.started.filter((one) => one.startsWith('-s '))).toHaveLength(1);
  });

  test('what the person changed there since is not written over; one that is not there is said to be missing', async () => {
    const { read, write, far } = setup();
    writeFileSync(join(far.folder, 'a.txt'), 'one\n');
    expect((await write.run({ path: 'a.txt', content: 'x' }, context())).text).toContain('and you have not read it');
    await read.run({ path: 'a.txt' }, context());
    writeFileSync(join(far.folder, 'a.txt'), 'theirs\n');
    expect((await write.run({ path: 'a.txt', content: 'x' }, context())).text).toContain('has changed since you last read or wrote it');
    expect(readFileSync(join(far.folder, 'a.txt'), 'utf8')).toBe('theirs\n');
    expect(await read.run({ path: 'none.txt' }, context())).toEqual({ ok: false, text: `There is no file ${join(far.folder, 'none.txt')}.` });
  });

  test('outside the project it is asked about, by where it really is: a link does not lead around that', async () => {
    const { write, far, asked, place } = setup();
    const etc = join(dirname(dirname(far.folder)), 'etc');
    mkdirSync(etc);
    writeFileSync(join(etc, 'app.conf'), 'a\n');
    symlinkSync(etc, join(far.folder, 'conf'));
    expect((await write.run({ path: 'conf/new.conf', content: 'x' }, context())).ok).toBe(false);
    expect((await write.run({ path: '~/.profile', content: 'x' }, context())).ok).toBe(false);
    expect(asked.map(({ action }) => action.kind === 'write' && thereOf(place, action.path))).toEqual([join(etc, 'new.conf'), join(far.user, '.profile')]);
    expect(existsSync(join(etc, 'new.conf'))).toBe(false);
    expect(readdirSync(far.user)).toEqual([]);
  });

  test('what sccode keeps for the session is read from this computer', async () => {
    const { read, files, home } = setup();
    const kept = join(files, 'out-1.txt');
    writeFileSync(kept, 'kept here\n');
    expect(await read.run({ path: kept }, context())).toEqual({ ok: true, text: '     1\tkept here' });
    writeFileSync(join(home.root, 'keys.json'), '{}');
    expect((await read.run({ path: join(home.root, 'keys.json') }, context())).ok).toBe(false);
  });

  test('when the connection breaks while one is written, what was begun beside it is named, and is gone once the files there are looked at again', async () => {
    const { read, write, far } = setup();
    writeFileSync(join(far.folder, 'a.txt'), 'old\n');
    // Not of this write, whatever it is called.
    writeFileSync(join(far.folder, '.sccode-000000000000'), 'stays\n');
    await read.run({ path: 'a.txt' }, context());
    const begun = (): string[] => readdirSync(far.folder).filter((name) => /^\.sccode-(?!0{12}$)/.test(name));
    let done = false;
    const writing = write.run({ path: 'a.txt', content: 'a new line\n'.repeat(1_000_000) }, context()).finally(() => (done = true));
    while (!done && begun().length === 0) await new Promise(setImmediate);
    const [name] = begun();
    far.cut();
    expect(name).toMatch(/^\.sccode-[0-9a-f]{12}$/);
    const { ok, text } = await writing;
    expect(ok).toBe(false);
    expect(text?.replace(/\(.*\)/, '(…)')).toBe(`Not written: ${join(far.folder, 'a.txt')}: the connection to web-1 broke meanwhile (…); whether it is there now is not known; a temporary file of it may be left there: ${join(far.folder, name!)}.`);
    expect(begun()).toEqual([name]);
    // Out of reach, and then reached again.
    far.down('ssh: connect to host 192.0.2.9 port 22: Connection refused');
    expect((await read.run({ path: 'a.txt' }, context())).ok).toBe(false);
    far.down(undefined);
    expect((await read.run({ path: '.' }, context())).text).toBe(`${far.folder} is a folder with 2 entries:\n.sccode-000000000000\na.txt`);
    expect(begun()).toEqual([]);
    expect(readFileSync(join(far.folder, 'a.txt'), 'utf8')).toBe('old\n');
    expect((await write.run({ path: 'a.txt', content: 'new\n' }, context())).ok).toBe(true);
  });

  test('a channel that has ended meanwhile is opened again; a server out of reach is said to be so', async () => {
    const { read, write, far } = setup();
    writeFileSync(join(far.folder, 'a.txt'), 'one\n');
    expect((await read.run({ path: 'a.txt' }, context())).ok).toBe(true);
    far.cut();
    await new Promise((wait) => setTimeout(wait, 100));
    expect((await read.run({ path: 'a.txt' }, context())).ok).toBe(true);
    far.down('ssh: connect to host 192.0.2.9 port 22: Connection refused');
    far.cut();
    await new Promise((wait) => setTimeout(wait, 100));
    expect(await read.run({ path: 'a.txt' }, context())).toEqual({ ok: false, text: 'Not read: ssh: connect to host 192.0.2.9 port 22: Connection refused.' });
    expect((await write.run({ path: 'b.txt', content: 'x' }, context())).text).toContain('Not written: ssh: connect to host');
  });
});

test.skipIf(!canBeFar)('the channel for files rests only when nothing of it is under way, however long that takes', async () => {
  const { machine, folder, started } = madeUpMachine('web-1', 50);
  writeFileSync(join(folder, 'a'), 'one');
  const long = machine.files(async (files) => {
    await new Promise((done) => setTimeout(done, 300));
    return files.look(join(folder, 'a'));
  });
  await machine.files((files) => files.look(folder));
  expect(await long).toMatchObject({ size: 3 });
  expect(started).toEqual(['-s web-1 sftp']);
  // Then it is shut, and opened again when it is needed.
  await new Promise((done) => setTimeout(done, 200));
  expect(await machine.files((files) => files.look(join(folder, 'a')))).toMatchObject({ size: 3 });
  expect(started).toEqual(['-s web-1 sftp', '-s web-1 sftp']);
  machine.close();
});

describe.skipIf(!canBeFar)('commands of a project on a server', () => {
  test('run in its folder there, in the account’s environment, and come back as any other', async () => {
    const { shell, far } = setup();
    writeFileSync(join(far.user, '.profile'), 'export FROM_PROFILE=yes\n');
    const ctx = context();
    expect(await shell.run({ command: 'pwd; echo "$FROM_PROFILE $HOME"; exit 3' }, ctx)).toEqual({ ok: false, text: `${far.folder}\nyes ${far.user}\n(exit code 3)` });
    expect(ctx.said.join('')).toContain(far.folder);
    mkdirSync(join(far.folder, 'web'));
    expect((await shell.run({ command: 'pwd', cwd: 'web' }, context())).text).toBe(join(far.folder, 'web'));
    expect((await shell.run({ command: 'pwd', cwd: '~' }, context())).text).toBe(far.user);
    expect((await shell.run({ command: 'pwd', cwd: 'none' }, context())).text).toMatch(/none.*\n\(exit code 1\)/s);
  });

  test('one that is too slow is stopped there; one in the background goes on, and is stopped with the session', async () => {
    const { shell, far } = setup();
    const pid = join(far.folder, 'pid');
    expect((await shell.run({ command: `echo $$ > pid; sleep 60`, timeout: 1 }, context())).text).toBe('(stopped after 1 s: it ran past its time)');
    // One of its programs is a moment longer about it, or its end is not yet known to the system: that is no program left there.
    expect((await shell.run({ command: `(trap 'sleep 0.1; exit' TERM; while :; do sleep 0.02; done) & echo $$ > pid; wait`, timeout: 1 }, context())).text).not.toContain('still running');
    const gone = (): boolean => {
      try {
        process.kill(Number(readFileSync(pid, 'utf8')), 0);
        return false;
      } catch {
        return true;
      }
    };
    expect(gone()).toBe(true);
    const result = await shell.run({ command: 'echo $$ > pid; echo listening; sleep 60', background: true }, context());
    expect(result.text).toContain('So far it printed:\nlistening');
    expect(gone()).toBe(false);
    shell.close();
    for (const limit = Date.now() + 5_000; !gone() && Date.now() < limit; ) await new Promise((wait) => setTimeout(wait, 20));
    expect(gone()).toBe(true);
  });

  test('a connection that breaks is said to have: nothing is run again, and nothing is run here instead', async () => {
    const { shell, far } = setup();
    const work = shell.run({ command: 'echo once >> times; echo up; sleep 60' }, context());
    for (const limit = Date.now() + 5_000; !existsSync(join(far.folder, 'times')) && Date.now() < limit; ) await new Promise((wait) => setTimeout(wait, 20));
    far.cut();
    expect((await work).text).toContain('the connection to web-1 broke while it ran');
    expect(readFileSync(join(far.folder, 'times'), 'utf8')).toBe('once\n');
    far.down('ssh: connect to host 192.0.2.9 port 22: Operation timed out');
    const not = await shell.run({ command: 'echo twice >> times' }, context());
    expect(not.ok).toBe(false);
    expect(not.text).toMatch(/Operation timed out[\s\S]*not run: web-1 could not be reached|Not run: web-1 cannot be reached: .*Operation timed out/);
    expect(readFileSync(join(far.folder, 'times'), 'utf8')).toBe('once\n');
    expect(homedir()).not.toBe(far.user);
  });
});
