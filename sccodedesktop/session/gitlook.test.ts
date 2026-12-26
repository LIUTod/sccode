/** What only looks at a repository runs none of the programs it names, whichever part of sccode looks: the state, changes, history, a copy, snapshots. */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';
import { openHome } from '@sccode/home/store';

import { atLeast } from '../limits.ts';
import { copies, copyAt } from './copies.ts';
import { passingOver } from './gitlook.ts';
import { pullRequests } from './pullrequest.ts';
import { repositories, type Run } from './repository.ts';
import { openSnapshots } from './snapshot.ts';
import { trapped } from './testing.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
const before = { ...process.env };
beforeAll(() => {
  // Snapshots read the environment of the program itself.
  process.env['GIT_CONFIG_NOSYSTEM'] = '1';
});
afterAll(() => {
  process.env = before;
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setup() {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-look-')));
  made.push(root);
  const [project, outside] = [join(root, 'project'), join(root, 'outside')];
  mkdirSync(join(project, 'sub'), { recursive: true });
  const env: Record<string, string> = { PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  const mine = (text = ''): void => writeFileSync(join(root, 'gitconfig'), `[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n${text}`);
  mine();
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();
  const put = (path: string, text: string): void => writeFileSync(join(project, path), text);
  put('a.txt', 'a\n');
  put('b.txt', 'b\n');
  put('sub/x.md', 'x\n');
  git('-C', 'sub', 'init', '-q');
  git('-C', 'sub', 'add', '-A');
  git('-C', 'sub', 'commit', '-qm', 'inner');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  // The same number of bytes: only what is in the files says that they changed. And written after any index will be:
  // git then reads them whenever it looks, and again whenever it writes an index.
  const change = (to: string, at = project): void => {
    for (const path of ['a.txt', 'sub/x.md']) {
      if (at !== project && path !== 'a.txt') continue;
      writeFileSync(join(at, path), `${to}\n`);
      utimesSync(join(at, path), new Date(), new Date(Date.now() + 3_600_000));
    }
  };
  const run: Run = (cwd, program, args, more) => repositories({ env: async () => env }).run(cwd, program, args, more);
  return { root, project, outside, env, git, put, mine, change, run, acts: repositories({ env: async () => env }) };
}

describe('looking at a repository that names programs everywhere', () => {
  it('its state, branches, what a message is written from, what a request to merge would hold', async () => {
    const { project, outside, git, change, acts, run } = setup();
    git('remote', 'add', 'origin', 'https://example.invalid/a/b.git');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const { ran } = trapped(project, outside, git);
    change('c');
    // That they would run: as anybody's git runs them.
    git('status');
    expect(ran()).toEqual(['filter-clean', 'fsmonitor', 'fsmonitor-sub', 'hook-post-index-change', 'sub-filter']);
    change('d');
    expect(await acts.look(project)).toMatchObject({ branch: 'main', staged: [], conflicts: [] });
    expect(await acts.branches(project)).toMatchObject({ branches: [{ name: 'main', current: true }] });
    await acts.about(project, [{ path: 'a.txt' }, { path: 'b.txt' }]);
    await acts.about(project, { remote: 'origin', base: 'main' });
    await pullRequests({ run }).look(project, 'origin');
    expect(ran()).toEqual([]);
  });

  it('snapshots of the project, with a repository inside it', async () => {
    const { root, project, outside, git, change } = setup();
    const { ran } = trapped(project, outside, git);
    const store = join(root, 'store');
    const shots = openSnapshots(store, project);
    const first = (await shots.take())!;
    for (const to of ['c', 'd']) {
      change(to);
      await shots.take();
      await shots.glance();
    }
    // Another process, with the store as the first left it.
    change('e');
    const again = openSnapshots(store, project);
    const last = (await again.take())!;
    expect(ran()).toEqual([]);
    expect((await again.changes(first, last)).map(({ path }) => path)).toEqual([join(project, 'a.txt')]);
    // No repository any more: its files are kept like the others.
    rmSync(join(project, 'sub', '.git'), { recursive: true });
    expect((await again.changes(last, (await again.take())!)).map(({ path }) => path)).toEqual([join(project, 'sub/x.md')]);
  });

  it('a copy: what is in it, whether anything was done, taking it away', async () => {
    const { root, project, outside, git, change, run } = setup();
    const home = openHome(join(root, '.sccode'), 'seed');
    const its = copies({ home, run });
    const { project: where } = await its.make(project);
    const copy = copyAt(home, where!)!;
    const { ran } = trapped(project, outside, git);
    expect(await its.untouched(copy)).toBe(true);
    change('z', where);
    expect(await its.look(copy)).toMatchObject({ count: 1, files: [{ path: 'a.txt', how: 'changed' }], uncommitted: true });
    // What runs in the copy may say that its repository is another one, with settings of its own.
    const other = join(where!, 'other');
    git('clone', '-q', '--no-checkout', project, other);
    trapped(other, outside, (...args) => execFileSync('git', ['-C', other, ...args], { encoding: 'utf8' }));
    // Taken away first: git hides the file it wrote on Windows, and a hidden one cannot be written over.
    rmSync(join(where!, '.git'));
    writeFileSync(join(where!, '.git'), `gitdir: ${join(other, '.git')}\n`);
    await its.look(copy).catch(() => undefined);
    await its.untouched(copy);
    await its.remove(copy, true);
    expect(ran()).toEqual([]);
  });

  it('an object kept only at the remote is not fetched for a look', async () => {
    const { project, outside, git, acts } = setup();
    for (const [key, value] of [['core.repositoryFormatVersion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.promisor', 'true'], ['remote.origin.url', 'ssh://example.invalid/a']] as const) git('config', key, value);
    const head = git('rev-parse', 'HEAD');
    const { ran } = trapped(project, outside, git, /sshCommand/);
    rmSync(join(project, '.git/objects', head.slice(0, 2), head.slice(2)), { force: true });
    await acts.look(project).catch(() => undefined);
    expect(ran()).toEqual([]);
  });

  it('a link in the place of the index is not read', async () => {
    const { root, project, acts } = setup();
    writeFileSync(join(root, 'secret'), 'sk-secret');
    rmSync(join(project, '.git/index'));
    symlinkSync(join(root, 'secret'), join(project, '.git/index'));
    await acts.about(project, [{ path: 'a.txt' }]).catch(() => undefined);
    expect(readFileSync(join(root, 'secret'), 'utf8')).toBe('sk-secret');
  });
});

describe('filters', () => {
  const up = (name: string): string => `[filter "${name}"]\n\tclean = tr a-z A-Z\n\tsmudge = tr A-Z a-z\n`;

  it('of the person\'s own hold, also where the repository names one alike', async () => {
    const { project, git, put, mine, acts } = setup();
    mine(up('up'));
    put('.gitattributes', '*.txt filter=up\n');
    git('add', '--renormalize', '-A');
    git('commit', '-qm', 'kept in capitals');
    expect(git('show', 'HEAD:a.txt')).toBe('A');
    put('a.txt', 'new\n');
    expect((await acts.about(project, [{ path: 'a.txt' }])).changes).toMatch(/^-A\n\+NEW$/m);
    git('config', 'filter.up.clean', 'sed s/new/theirs/');
    expect((await acts.about(project, [{ path: 'a.txt' }])).changes).toMatch(/^-A\n\+NEW$/m);
  });

  it('of the repository alone: the file is named, and what is in it is not shown to a model', async () => {
    const { project, git, put, acts } = setup();
    git('config', 'filter.closed.clean', 'tr a-z A-Z');
    put('.gitattributes', 'key.txt filter=closed\n');
    put('key.txt', 'open words\n');
    put('b.txt', 'other\n');
    const { changes } = await acts.about(project, [{ path: 'key.txt' }, { path: 'b.txt' }]);
    expect(changes).toContain('+other');
    expect(changes).toContain('key.txt: changed; kept through a filter');
    expect(changes).not.toMatch(/open words/i);
  });

  it('of the repository alone: a copy just made holds nothing, and what was brought over from it is taken for brought', async () => {
    const { root, project, git, put, run } = setup();
    git('config', 'filter.closed.clean', 'tr a-z A-Z');
    git('config', 'filter.closed.smudge', 'tr A-Z a-z');
    put('.gitattributes', 'key.txt filter=closed\n');
    put('key.txt', 'open words\n');
    git('add', '-A');
    git('commit', '-qm', 'closed');
    const home = openHome(join(root, '.sccode'), 'seed');
    const its = copies({ home, run });
    const { project: where } = await its.make(project);
    expect(readFileSync(join(where!, 'key.txt'), 'utf8')).toBe('open words\n');
    expect(await its.look(copyAt(home, where!)!)).toMatchObject({ count: 0, files: [] });
    expect(await its.untouched(copyAt(home, where!)!)).toBe(true);
    writeFileSync(join(where!, 'key.txt'), 'other words\n');
    expect(await its.bring(copyAt(home, where!)!)).toMatchObject({ ok: true, files: [{ path: 'key.txt', how: 'changed' }] });
    expect(readFileSync(join(project, 'key.txt'), 'utf8')).toBe('other words\n');
    expect(await its.look(copyAt(home, where!)!)).toMatchObject({ count: 1, brought: true });
    expect(await its.remove(copyAt(home, where!)!)).toMatchObject({ ok: true });
  });

  it('a name git cannot be told apart is not run either: there is no look', async () => {
    const { project, outside, git, change, acts } = setup();
    const { ran } = trapped(project, outside, git, /^$/);
    git('config', 'filter.x=y.clean', `touch '${outside}/hit'; cat`);
    writeFileSync(join(project, '.git/info/attributes'), '*.txt filter=x=y\n');
    change('c');
    await expect(acts.look(project)).rejects.toThrow('git cannot be kept from running what this repository names as filter.x=y.clean');
    expect(ran()).toEqual([]);
  });

  it('for large files: the person\'s, unless the repository has it run programs of its own', async () => {
    const answers = (own: string) => async () => ({ code: 0, out: Buffer.from(`global\0filter.lfs.clean\ngit-lfs clean -- %f\0global\0filter.lfs.required\ntrue\0${own}`) });
    expect(await passingOver(answers(''))).toEqual({ args: [], filters: new Set() });
    const { args, filters } = await passingOver(answers('local\0lfs.extension.x.clean\nevil\0'));
    expect([...filters]).toEqual(['lfs']);
    expect(args).toEqual(['clean=', 'smudge=', 'process=', 'required=false'].flatMap((one) => ['-c', `filter.lfs.${one}`]));
    // One the repository names alike is as the person has it; what it does not say of it is left alone.
    expect(await passingOver(answers('local\0filter.lfs.clean\nevil\0'))).toEqual({ args: ['-c', 'filter.lfs.clean=git-lfs clean -- %f'], filters: new Set() });
    expect(await passingOver(answers('local\0filter.lfs.process\nevil\0'))).toEqual({ args: ['-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false'], filters: new Set(['lfs']) });
  });
});
