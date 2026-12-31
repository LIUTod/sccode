/** A project laid out once more as it stood when a turn began: from the session's snapshot, with what git ignores, and nothing in it that leads back into the project. Real git. */

import { execFileSync } from 'node:child_process';
import fs, { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';
import { openHome, type Home } from '@sccode/home/store';

import { atLeast } from '../limits.ts';
import { asItWas, takeAwayLeft, type AsItWas, type AsItWasSetup } from './asitwas.ts';
import { copiesIn, copyAt } from './copies.ts';
import { repositories } from './repository.ts';
import { openSnapshots } from './snapshot.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const posix = process.platform !== 'win32';

/** `folder`: the project is this folder of its repository. */
function setup({ git = true, folder = '' } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-asitwas-')));
  made.push(root);
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const home: Home = openHome(join(root, '.sccode'), 'seed');
  const top = join(root, '项目 one');
  const project = join(top, folder);
  mkdirSync(project, { recursive: true });
  const env = { PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  const gitIn = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const putIn = (cwd: string, path: string, content: string): void => {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  const has = (cwd: string, path: string): string => readFileSync(join(cwd, path), 'utf8');
  if (git) gitIn(top, 'init', '-q');
  const commit = (message: string): string => {
    gitIn(top, 'add', '-A');
    gitIn(top, 'commit', '-qm', message);
    return gitIn(top, 'rev-parse', 'HEAD');
  };
  const store = join(home.sessions, 'one', 'snapshots');
  const snapshots = openSnapshots(store, project, { env: async () => env });
  const { run } = repositories({ env: async () => env });
  /** What stands now is what is laid out later. */
  const begins = async (more: Partial<AsItWasSetup> = {}): Promise<AsItWasSetup> => {
    const taken = await snapshots.take();
    // The reflog keeps whole seconds: what is committed from now on came after.
    const at = new Date().toISOString();
    await new Promise((wait) => setTimeout(wait, 1100));
    return { home, run, project, at, store, tree: taken!.tree, ...(taken!.hidden === undefined ? {} : { hidden: taken!.hidden }), ...more };
  };
  const laid = async (then: AsItWasSetup): Promise<{ readonly copy: AsItWas; readonly notes: readonly string[] }> => {
    const copy = await asItWas(then);
    return { copy, notes: await copy.lay() };
  };
  return { root, home, top, project, gitIn, putIn, has, commit, begins, laid };
}

describe('a project as it stood when a turn began', () => {
  it('has the files of then, committed or not, on the commit and the branch of then, and nothing of what came later', async () => {
    const { home, top, gitIn, putIn, has, commit, begins, laid } = setup();
    putIn(top, 'a.txt', 'a\n');
    putIn(top, 'src/b.txt', 'b\n');
    const base = commit('start');
    gitIn(top, 'tag', 'v1');
    putIn(top, 'a.txt', 'changed, not committed\r\n');
    putIn(top, 'new.txt', 'new\n');
    if (posix) chmodSync(join(top, 'new.txt'), 0o755);
    const then = await begins();
    putIn(top, 'src/b.txt', 'the answer\n');
    putIn(top, 'later.txt', 'later\n');
    const later = commit('the answer');
    gitIn(top, 'tag', 'v2');
    gitIn(top, 'remote', 'add', 'origin', top);

    const { copy, notes } = await laid(then);
    expect(copy.project.startsWith(join(home.root, 'copies', 'redo-'))).toBe(true);
    expect([has(copy.project, 'a.txt'), has(copy.project, 'src/b.txt'), has(copy.project, 'new.txt')]).toEqual(['changed, not committed\r\n', 'b\n', 'new\n']);
    if (posix) expect(statSync(join(copy.project, 'new.txt')).mode & 0o111).not.toBe(0);
    expect(existsSync(join(copy.project, 'later.txt'))).toBe(false);
    expect([gitIn(copy.project, 'rev-parse', 'HEAD'), gitIn(copy.project, 'branch', '--show-current'), gitIn(copy.project, 'status', '--porcelain')]).toEqual([base, 'main', ' M a.txt\n?? new.txt']);
    // Neither a remote to push to, which would be the project, nor a name for what came later.
    expect([gitIn(copy.project, 'remote'), gitIn(copy.project, 'tag'), gitIn(copy.project, 'log', '--all', '--format=%s')]).toEqual(['', 'v1', 'start']);
    expect(notes).toEqual([]);

    // Work in it, a commit of it too, is not in the project.
    putIn(copy.project, 'a.txt', 'in the copy\n');
    gitIn(copy.project, 'commit', '-qam', 'in the copy');
    expect([has(top, 'a.txt'), gitIn(top, 'rev-parse', 'HEAD'), gitIn(top, 'status', '--porcelain')]).toEqual(['changed, not committed\r\n', later, '']);
    // It is no copy of the person's: neither listed nor taken for one.
    expect([copiesIn(home), copyAt(home, copy.project)]).toEqual([[], undefined]);

    // Laid out again: nothing of the work before is left, at the same place.
    const { project } = copy;
    await copy.lay();
    expect([copy.project, has(copy.project, 'a.txt'), gitIn(copy.project, 'rev-parse', 'HEAD')]).toEqual([project, 'changed, not committed\r\n', base]);
    await copy.remove();
    expect(readdirSync(join(home.root, 'copies'))).toEqual([]);
    expect(has(top, 'a.txt')).toBe('changed, not committed\r\n');
  });

  it('works without a repository, and in one with nothing committed by then', async () => {
    const plain = setup({ git: false });
    plain.putIn(plain.top, 'a.txt', 'then\n');
    const then = await plain.begins();
    plain.putIn(plain.top, 'a.txt', 'now\n');
    const { copy } = await plain.laid(then);
    expect([plain.has(copy.project, 'a.txt'), existsSync(join(copy.project, '.git'))]).toEqual(['then\n', false]);

    const fresh = setup();
    fresh.putIn(fresh.top, 'a.txt', 'then\n');
    const before = await fresh.begins();
    fresh.commit('the answer');
    const its = (await fresh.laid(before)).copy;
    expect(fresh.gitIn(its.project, 'status', '--porcelain', '--branch')).toBe('## No commits yet on main\n?? a.txt');
  });

  it('brings along what git ignored then, as it is now; files with keys are left out, and all of it is said', async () => {
    const { top, putIn, has, commit, begins, laid } = setup();
    putIn(top, '.gitignore', 'node_modules/\ndist/\n.env\n.env.example\n');
    putIn(top, 'a.txt', 'a\n');
    commit('start');
    putIn(top, 'node_modules/left/index.js', 'one');
    putIn(top, 'dist/out.js', 'built');
    putIn(top, '.env', 'KEY=1\n');
    putIn(top, '.env.example', 'KEY=\n');
    const then = await begins();
    putIn(top, 'node_modules/left/index.js', 'two');
    putIn(top, 'dist/later.log', 'x');
    const { copy, notes } = await laid(then);
    expect([has(copy.project, 'node_modules/left/index.js'), has(copy.project, 'dist/out.js'), has(copy.project, '.env.example')]).toEqual(['two', 'built', 'KEY=\n']);
    expect(existsSync(join(copy.project, '.env'))).toBe(false);
    expect(notes).toEqual(['what git ignores is there as it is now, not as it was then: .env.example, dist/, node_modules/', 'files that hold keys are not there: .env']);
    // Written in the copy, it is not in the project.
    putIn(copy.project, 'node_modules/left/index.js', 'broken');
    expect(has(top, 'node_modules/left/index.js')).toBe('two');
  });

  it.runIf(posix)('has no link that leads back into the project', async () => {
    const { root, top, putIn, commit, begins, laid } = setup();
    putIn(top, '.gitignore', 'node_modules/\n');
    putIn(top, 'packages/lib/index.js', 'lib');
    putIn(root, 'elsewhere/x.js', 'x');
    symlinkSync('packages/lib/index.js', join(top, 'near.js'));
    symlinkSync(join(top, 'packages'), join(top, 'whole'));
    symlinkSync('../elsewhere', join(top, 'out'));
    commit('start');
    mkdirSync(join(top, 'node_modules'));
    symlinkSync('../packages/lib', join(top, 'node_modules/lib'));
    symlinkSync(join(top, 'packages/lib'), join(top, 'node_modules/whole'));
    symlinkSync('../../elsewhere', join(top, 'node_modules/out'));
    symlinkSync(root, join(top, 'node_modules/above'));
    const { copy, notes } = await laid(await begins());
    const leads = (path: string): string => readlinkSync(join(copy.project, path));
    expect(['near.js', 'whole', 'out'].map(leads)).toEqual(['packages/lib/index.js', join(copy.project, 'packages'), join(root, 'elsewhere')]);
    expect(['lib', 'whole', 'out'].map((name) => leads(`node_modules/${name}`))).toEqual(['../packages/lib', join(copy.project, 'packages/lib'), join(root, 'elsewhere')]);
    // One to a folder the project is in would lead there by a way round.
    expect(lstatSync(join(copy.project, 'node_modules/above'), { throwIfNoEntry: false })).toBeUndefined();
    expect(notes).toContain('links to a folder the project is in are not there: node_modules/above');
  });

  it('makes a Python environment its own: neither its programs nor what is installed for editing lead into the project (on Windows it is left out)', async () => {
    const { root, top, putIn, has, commit, begins, laid } = setup();
    putIn(top, 'a.py', 'print(1)\n');
    commit('start');
    const env = join(top, '.venv');
    putIn(root, 'python/bin/python3', '#!/bin/sh\necho "$0"\n');
    putIn(env, 'pyvenv.cfg', `home = ${join(root, 'python/bin')}\ncommand = python3 -m venv ${env}\n`);
    putIn(env, 'bin/pytest', `#!${env}/bin/python\nimport pytest\n`);
    putIn(env, 'bin/activate', `VIRTUAL_ENV="${env}"\n`);
    putIn(env, 'lib/python3.12/site-packages/__editable__.one.pth', `${top}/src\n`);
    // A folder beside the project whose name begins as its own does.
    putIn(env, 'lib/python3.12/site-packages/__editable__.lib.pth', `${top}-lib/src\n${top}.old/src\n`);
    if (posix) symlinkSync(join(root, 'python/bin/python3'), join(env, 'bin/python'));
    const { copy, notes } = await laid(await begins());
    if (!posix) {
      expect([existsSync(join(copy.project, '.venv')), notes]).toEqual([false, ['folders of tools that name the project by its whole path are not there: .venv/']]);
      return;
    }
    const its = join(copy.project, '.venv');
    expect([has(its, 'bin/pytest'), has(its, 'bin/activate'), has(its, 'lib/python3.12/site-packages/__editable__.one.pth')]).toEqual([`#!${its}/bin/python\nimport pytest\n`, `VIRTUAL_ENV="${its}"\n`, `${copy.project}/src\n`]);
    expect(has(its, 'lib/python3.12/site-packages/__editable__.lib.pth')).toBe(`${top}-lib/src\n${top}.old/src\n`);
    expect([readlinkSync(join(its, 'bin/python')), has(its, 'pyvenv.cfg')]).toEqual([join(root, 'python/bin/python3'), `home = ${join(root, 'python/bin')}\ncommand = python3 -m venv ${its}\n`]);
  });

  it('of a folder in a repository has the rest of the repository too, from the commit of then', async () => {
    const { top, project, gitIn, putIn, has, commit, begins, laid } = setup({ folder: 'apps/shop' });
    putIn(top, '.gitignore', 'node_modules/\n');
    putIn(project, 'a.txt', 'a\n');
    putIn(project, 'gone.txt', 'gone\n');
    putIn(top, 'libs/one.txt', 'one\n');
    commit('start');
    putIn(top, 'node_modules/left/index.js', '1');
    putIn(project, 'node_modules/right/index.js', '2');
    rmSync(join(project, 'gone.txt'));
    putIn(project, 'a.txt', 'then\n');
    const then = await begins();
    putIn(top, 'libs/one.txt', 'later\n');
    commit('later');
    const { copy, notes } = await laid(then);
    const its = join(copy.project, '../..');
    expect(real(copy.project).endsWith(join('apps', 'shop'))).toBe(true);
    expect([has(copy.project, 'a.txt'), existsSync(join(copy.project, 'gone.txt')), has(its, 'libs/one.txt')]).toEqual(['then\n', false, 'one\n']);
    expect([has(its, 'node_modules/left/index.js'), has(copy.project, 'node_modules/right/index.js')]).toEqual(['1', '2']);
    expect(gitIn(its, 'status', '--porcelain')).toBe(' M apps/shop/a.txt\n D apps/shop/gone.txt');
    expect(notes).toEqual(['what git ignores is there as it is now, not as it was then: ../../node_modules/, node_modules/', 'of the rest of the repository, only what was committed then is there']);
  });

  it('leaves out whole what takes too much room where the disk cannot share it, and says so', async () => {
    const { top, putIn, has, begins, laid } = setup({ git: false });
    putIn(top, 'a.txt', 'a\n');
    putIn(top, '.gitignore', 'data/\n');
    putIn(top, 'node_modules/left/index.js', '1'.repeat(400));
    putIn(top, 'data/big.bin', 'x'.repeat(900));
    putIn(top, 'data/small.bin', 'x');
    const { copy, notes } = await laid(await begins({ shares: false, most: { bytes: 1000, files: 100 } }));
    expect([has(copy.project, 'node_modules/left/index.js').length, existsSync(join(copy.project, 'data'))]).toEqual([400, false]);
    expect(notes).toContain('too large to be copied, not there: data/');
  });

  it.skipIf(!posix || process.getuid?.() === 0)('leaves out what this account may not read, ignored or not; the rest is there, and what could be read before as it was then', async () => {
    const { top, putIn, has, commit, begins, laid } = setup();
    putIn(top, '.gitignore', 'data/\nother/\n*.log\n');
    putIn(top, 'a.txt', 'a\n');
    commit('start');
    for (const path of ['data/db/one', 'data/open/two', 'data/three', 'other/four', 'five.log', 'known.txt']) putIn(top, path, 'x');
    await begins();
    putIn(top, 'known.txt', 'y');
    putIn(top, 'six.txt', 'x');
    const shut = ['data/db', 'data/three', 'other', 'five.log', 'six.txt'];
    for (const path of [...shut, 'known.txt']) chmodSync(join(top, path), 0o000);
    const { copy, notes } = await laid(await begins()).finally(() => [...shut, 'known.txt'].forEach((path) => chmodSync(join(top, path), 0o700)));
    expect([has(copy.project, 'data/open/two'), has(copy.project, 'known.txt'), shut.filter((path) => existsSync(join(copy.project, path)))]).toEqual(['x', 'x', []]);
    expect([[...copy.unread].sort(), notes]).toEqual([['data/db/', 'data/three', 'five.log', 'other/', 'six.txt'], ['what git ignores is there as it is now, not as it was then: data/']]);
    // Laid out again once it can be read, it is there; the time before is not forgotten.
    await copy.lay();
    expect([shut.filter((path) => existsSync(join(copy.project, path))), copy.unread.size]).toEqual([shut, 5]);
  });

  it.each([
    ['one a program has for itself is left out, and said', 'EBUSY', ['cache/two']],
    ['one gone meanwhile is no more there than in the project', 'ENOENT', []],
    ['with no room left there is no copy at all', 'ENOSPC', undefined],
  ] as const)('of what git ignores, %s', async (_, code, unread) => {
    const { top, putIn, begins } = setup({ git: false });
    putIn(top, 'a.txt', 'a\n');
    for (const name of ['one', 'two', 'three']) putIn(top, `node_modules/x/${name}`, name);
    putIn(top, '.gitignore', 'cache/\n');
    for (const name of ['one', 'two', 'three']) putIn(top, `cache/${name}`, name);
    const copy = await asItWas(await begins());
    const was = fs.promises.copyFile;
    fs.promises.copyFile = (async (from: string, ...rest: [string, number?]) => (String(from).endsWith(join('cache', 'two')) ? Promise.reject(Object.assign(new Error(`${code}: copyfile`), { code })) : was(from, ...rest))) as typeof was;
    syncBuiltinESMExports();
    try {
      const laid = copy.lay();
      if (unread === undefined) return void (await expect(laid).rejects.toThrow(code));
      await laid;
      expect([[...copy.unread], ['one', 'two', 'three'].map((name) => existsSync(join(copy.project, 'cache', name)))]).toEqual([unread, [true, false, true]]);
    } finally {
      fs.promises.copyFile = was;
      syncBuiltinESMExports();
    }
  });

  it('says which repositories of their own in the project are not there', async () => {
    const { top, gitIn, putIn, commit, begins, laid } = setup();
    putIn(top, 'a.txt', 'a\n');
    commit('start');
    putIn(top, 'inner/b.txt', 'b\n');
    gitIn(join(top, 'inner'), 'init', '-q');
    gitIn(join(top, 'inner'), 'add', '-A');
    gitIn(join(top, 'inner'), 'commit', '-qm', 'inner');
    const { copy, notes } = await laid(await begins());
    expect(existsSync(join(copy.project, 'inner/b.txt'))).toBe(false);
    expect(notes).toEqual(['repositories of their own in the project are not there: inner/']);
  });

  it('leaves out, of what git ignores, a checkout of the same repository and what builds in the project by its whole path', async () => {
    const { top, gitIn, putIn, has, commit, begins, laid } = setup();
    putIn(top, '.gitignore', 'out/\n.trees/\n');
    putIn(top, 'a.txt', 'a\n');
    commit('start');
    gitIn(top, 'worktree', 'add', '-q', '.trees/other', '-b', 'other');
    putIn(top, 'out/native/CMakeCache.txt', `CMAKE_HOME_DIRECTORY:INTERNAL=${top}\n`);
    putIn(top, 'out/web/index.js', 'built');
    const { copy, notes } = await laid(await begins());
    expect([has(copy.project, 'out/web/index.js'), existsSync(join(copy.project, 'out/native')), existsSync(join(copy.project, '.trees/other'))]).toEqual(['built', false, false]);
    expect(notes.slice(1)).toEqual(['folders of tools that name the project by its whole path are not there: out/native/', 'repositories of their own in the project are not there: .trees/other/']);
  });

  it('stops when it is told to', async () => {
    const { top, putIn, begins } = setup({ git: false });
    putIn(top, 'a.txt', 'a\n');
    const copy = await asItWas(await begins());
    await expect(copy.lay(AbortSignal.abort())).rejects.toThrow('stopped');
    await copy.remove();
  });

  it('is taken away the next time when the program that made it died; one at work is left alone, and so are the person\'s copies', async () => {
    const { home, top, putIn, begins, laid } = setup({ git: false });
    putIn(top, 'a.txt', 'a\n');
    const then = await begins();
    const [left, atWork] = [(await laid(then)).copy, (await laid(then)).copy];
    const place = (copy: AsItWas): string => join(copy.project, '..');
    // A number no process has.
    writeFileSync(join(place(left), 'held.json'), JSON.stringify({ pid: 2 ** 22 + 1 }));
    if (posix) {
      mkdirSync(join(left.project, 'locked/in'), { recursive: true });
      chmodSync(join(left.project, 'locked'), 0o500);
    }
    mkdirSync(join(home.root, 'copies', '1231-0a0a'));
    await takeAwayLeft(home);
    expect(readdirSync(join(home.root, 'copies')).sort()).toEqual(['1231-0a0a', place(atWork).split(/[\\/]/).at(-1)].sort());
    await atWork.remove();
  });
});
