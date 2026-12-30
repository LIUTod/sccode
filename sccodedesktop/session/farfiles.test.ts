/** The files of a project on a server are read as those of one here: the same folder, asked both ways, gives the same answers. */

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { canBeFar, madeUpMachine } from '../hands/far/testing.ts';
import { farProjectFiles } from './farfiles.ts';
import { settingsIn } from './gitlook.ts';
import { gitStateIn } from './gitstate.ts';
import { ownGround, projectFiles } from './projectfiles.ts';

const spare = mkdtempSync(join(tmpdir(), 'sccode-farfiles-'));
const open: (() => void)[] = [];
afterAll(() => {
  for (const close of open) close();
  rmSync(spare, { recursive: true, force: true });
});
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function setup(files: Readonly<Record<string, string | Buffer>>, repository = true) {
  const far = madeUpMachine();
  open.push(() => far.machine.close());
  const put = (path: string, content: string | Buffer): void => {
    mkdirSync(dirname(join(far.folder, path)), { recursive: true });
    writeFileSync(join(far.folder, path), content);
  };
  for (const [path, content] of Object.entries(files)) put(path, content);
  if (repository) git(far.folder, 'init', '-q', '-b', 'main');
  return { ...far, put, there: farProjectFiles(far.machine), here: projectFiles(ownGround({ home: join(spare, 'home'), spare: join(spare, 'spare.git') })) };
}
/** Times come from there in whole seconds. */
const whole = <T extends { readonly changed: number }>(file: T): T => ({ ...file, changed: Math.floor(file.changed / 1000) * 1000 });
const commit = (folder: string): void => void (git(folder, 'add', '-A'), git(folder, 'commit', '-qm', 'start'));

describe.skipIf(!canBeFar)('the same as here', () => {
  let its: ReturnType<typeof setup>;
  beforeEach(() => {
    its = setup({ 'src/a.ts': 'one\ntwo\n', "src/it's \"b\" 中.ts": 'x\n', 'b10.txt': '', 'b9.txt': 'nine\n', 'dist/x.js': '', 'dist/kept.js': '', '.gitignore': 'dist/\n*.local\n', 'my.local': '', 'data.bin': Buffer.from([0, 1, 2, 3]) });
    git(its.folder, 'add', '-f', 'dist/kept.js');
    commit(its.folder);
    git(its.folder, 'mv', 'b9.txt', 'nine.txt');
    its.put('src/a.ts', 'one\n2\nthree\n');
    its.put('new/deep/c.md', '# c\n\nwords');
    its.put('new.bin', Buffer.from([0, 9]));
    symlinkSync('src', join(its.folder, 'link'));
    symlinkSync('/etc', join(its.folder, 'out'));
    rmSync(join(its.folder, 'b10.txt'));
  });

  it('a folder as it is opened, also what is ignored', async () => {
    const { there, here, folder } = its;
    for (const [at, all] of [['', false], ['', true], ['src', false], ['dist', true], ['link', false]] as const) expect(await there.list(folder, at, all)).toEqual(await here.list(folder, at, all));
    expect((await there.list(folder, 'src', false)).map(({ name }) => name)).toEqual(['a.ts', "it's \"b\" 中.ts"]);
  });

  it('a file, and which of some are there', async () => {
    const { there, here, folder } = its;
    for (const path of ['src/a.ts', 'data.bin', "src/it's \"b\" 中.ts"]) expect(await there.read(folder, path)).toEqual(whole(await here.read(folder, path)));
    const asked = ['src/a.ts', 'src', 'none.ts', '../x', 'out/hosts', 'nine.txt'];
    expect(await there.exist(folder, asked)).toEqual(await here.exist(folder, asked));
    expect(await there.sizes(folder, ['src/a.ts', 'src', 'none'])).toEqual([12, null, null]);
    expect(await there.whole(folder, 'data.bin', 100)).toMatchObject({ bytes: Buffer.from([0, 1, 2, 3]) });
    expect(await there.whole(folder, 'data.bin', 3)).toMatchObject({ size: 4 });
  });

  it('a finished document anywhere else, by its whole path, and nothing but a document', async () => {
    const { there, folder, user } = its;
    writeFileSync(join(user, 'report.pdf'), '%PDF');
    writeFileSync(join(user, 'run.sh'), 'exit\n');
    expect(await there.sizes(folder, [join(user, 'report.pdf'), join(user, 'run.sh'), join(user, 'none.pdf')])).toEqual([4, null, null]);
    expect(await there.whole(folder, join(user, 'report.pdf'), 100)).toMatchObject({ bytes: Buffer.from('%PDF') });
    await expect(there.whole(folder, join(user, 'run.sh'), 100)).rejects.toThrow('is not a document');
  });

  it('nothing outside of the project, and why not', async () => {
    const { there, folder } = its;
    await expect(there.read(folder, '../../etc/passwd')).rejects.toThrow('is not');
    await expect(there.read(folder, '/etc/passwd')).rejects.toThrow('is not in the project');
    await expect(there.read(folder, 'out/hosts')).rejects.toThrow('is not in the project');
    await expect(there.read(folder, 'none.ts')).rejects.toThrow('is not there');
    await expect(there.list(join(folder, 'none'), '', false)).rejects.toThrow('is not a project folder');
  });

  it('every file for finding one, those touched lately first', async () => {
    const { there, here, folder } = its;
    const [far, near] = [await there.index(folder), await here.index(folder)];
    expect(far.paths.split('\0').sort()).toEqual(near.paths.split('\0').sort());
    expect(new Map(far.recent)).toEqual(new Map(near.recent.map(([path, at]) => [path, whole({ changed: at }).changed])));
  });

  it('what is not committed, its two sides, and the state in the title bar', async () => {
    const { there, here, folder } = its;
    const [far, near] = [await there.head(folder), await here.head(folder)];
    const bare = (head: typeof far) => ({ ...head, files: head?.files.map(({ stamp: _stamp, ...file }) => file) });
    expect(bare(far)).toEqual(bare(near));
    expect(far).toMatchObject({ branch: 'main', count: 7 });
    expect(await there.headSides(folder, 'src/a.ts')).toEqual(await here.headSides(folder, 'src/a.ts'));
    expect(await there.headSides(folder, 'nine.txt', 'b9.txt')).toEqual(await here.headSides(folder, 'nine.txt', 'b9.txt'));
    expect(await there.state(folder)).toEqual(await gitStateIn(folder));
    // Another state of a file has another stamp.
    const stampOf = (head: typeof far) => head?.files.find(({ path }) => path === 'src/a.ts')?.stamp;
    its.put('src/a.ts', 'four\n');
    const [four, now] = [stampOf(await there.head(folder)), statSync(join(folder, 'src/a.ts')).mtime];
    expect(four).not.toBe(stampOf(far));
    // As long and as old, to the second: told apart by when it was first seen, and the same from then on.
    its.put('src/a.ts', 'five\n');
    utimesSync(join(folder, 'src/a.ts'), now, now);
    await new Promise((wait) => setTimeout(wait, 2_100));
    const five = stampOf(await there.head(folder));
    expect(five).not.toBe(four);
    expect(stampOf(await there.head(folder))).toBe(five);
  });
});

describe.skipIf(!canBeFar)('a server', () => {
  it('a folder in no repository: nothing is made for it, and its files are found all the same', async () => {
    const { there, folder, started } = setup({ 'a.txt': '1', 'sub/deep/b.txt': '2', 'node_modules/x/y.js': '' }, false);
    expect(await there.head(folder)).toBeUndefined();
    expect(await there.state(folder)).toBeUndefined();
    expect((await there.index(folder)).paths.split('\0').sort()).toEqual(['a.txt', 'sub/deep/b.txt']);
    expect((await there.list(folder, '', false)).map(({ name }) => name)).toEqual(['sub', 'a.txt']);
    expect(started.join('\n')).not.toContain('init');
  });

  it('what is asked of git in one breath goes there as one command', async () => {
    const { there, folder, started } = setup({ 'a.txt': '1' });
    commit(folder);
    await there.index(folder);
    started.length = 0;
    await there.index(folder);
    // Whether there is a filter to pass over, and the five lists.
    expect(started.length).toBeLessThanOrEqual(2);
  });

  it('that is not reached says so, and does not say that the project is not there', async () => {
    const { there, folder, down } = setup({ 'a.txt': '1' });
    down('Connection refused');
    await expect(there.list(folder, '', false)).rejects.toThrow('Connection refused');
    await expect(there.read(folder, 'a.txt')).rejects.toThrow('Connection refused');
    // Not that they are gone.
    await expect(there.sizes(folder, ['a.txt'])).rejects.toThrow('Connection refused');
  });

  it('with an older git: what the project ignores is told, and what is not committed', async () => {
    const { there, folder, put, user } = setup({ 'a.txt': '1\n', '.gitignore': 'out/\n', 'out/x': '' });
    commit(folder);
    put('a.txt', '2\n');
    const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    // As git 1.8 answers what it does not know yet.
    mkdirSync(join(user, 'bin'));
    writeFileSync(join(user, 'bin', 'git'), `#!/bin/sh\nfor one; do case $one in --show-scope|--no-index|--porcelain=*) exit 129;; esac; done\nexec '${real}' "$@"\n`);
    chmodSync(join(user, 'bin', 'git'), 0o755);
    writeFileSync(join(user, '.profile'), `PATH='${join(user, 'bin')}':$PATH\n`);
    git(folder, 'config', 'filter.x.clean', 'false');
    expect((await there.list(folder, '', false)).map(({ name }) => name)).toEqual(['.gitignore', 'a.txt']);
    expect(await there.head(folder)).toMatchObject({ branch: 'main', files: [{ path: 'a.txt', added: 1, removed: 1 }] });
    expect(await there.state(folder)).toEqual({ branch: 'main', ahead: 0, changed: 1 });
  });
});

it('settings of a git that does not say where each is from', async () => {
  const folder = mkdtempSync(join(spare, 'older-'));
  git(folder, 'init', '-q');
  git(folder, 'config', 'filter.x.clean', 'cat');
  const asked = (args: readonly string[]) =>
    Promise.resolve(args.includes('--show-scope') ? { code: 129, out: Buffer.alloc(0) } : { code: 0, out: execFileSync('git', args as string[], { cwd: folder }) });
  const plain = (args: readonly string[]) => Promise.resolve({ code: 0, out: execFileSync('git', args as string[], { cwd: folder }) });
  expect(await settingsIn(asked)).toEqual(await settingsIn(plain));
});
