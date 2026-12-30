/**
 * The person's own git acts: a commit of what was chosen and nothing else, taken back, pushed, branches. Real git, a bare
 * repository as the remote. The cases hold wherever the repository lies: on this computer (`repository.test.ts`), or on a
 * server (`farrepository.test.ts`).
 */

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';

import { atLeast } from '../limits.ts';
import type { Chosen, Repositories } from './repository.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

export interface Where {
  /** The acts, for one whose home folder is `root`, with the git settings there (`gitconfig`). */
  readonly acts: (root: string, env: Readonly<Record<string, string>>) => Repositories;
  /** How the state of a file is listed there. */
  readonly stampOf: (path: string) => string;
}
let where: Where;
const stampOf = (path: string): string => where.stampOf(path);

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** No settings of whoever runs the tests: a name, an address, nothing else. */
const environment = (root: string): Record<string, string> => ({ PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') });

function setup(files: Readonly<Record<string, string | Buffer>>, options: { remote?: boolean } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-repository-')));
  made.push(root);
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const project = join(root, '项目 one');
  mkdirSync(project);
  const env = environment(root);
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const put = (path: string, content: string | Buffer): void => {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), content);
  };
  for (const [path, content] of Object.entries(files)) put(path, content);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  if (options.remote === true) {
    execFileSync('git', ['init', '-q', '--bare', join(root, 'remote.git')], { env });
    git('remote', 'add', 'origin', join(root, 'remote.git'));
    git('push', '-q', '-u', 'origin', 'main');
  }
  const hook = (name: string, script: string): void => {
    writeFileSync(join(project, '.git/hooks', name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(project, '.git/hooks', name), 0o755);
  };
  const pick = (path: string, more: Partial<Chosen> = {}): Chosen => ({ path, stamp: stampOf(join(project, path)), ...more });
  const has = (path: string): string => readFileSync(join(project, path), 'utf8');
  return { root, project, env, git, put, hook, pick, has, acts: where.acts(root, env) };
}
/** Goes on for half a minute, a moment at a time: ended, it leaves nothing behind that lives on in the folder. */
const AND_ON = 'n=0; while [ $n -lt 300 ]; do sleep 0.1; n=$((n+1)); done';
const lines = (count: number, change: Readonly<Record<number, string>> = {}): string => Array.from({ length: count }, (_, i) => `${change[i + 1] ?? `line ${String(i + 1)}`}\n`).join('');
/** One changed line with the three around it, as the window's difference gives it. */
const stretch = (at: number, is: string, was: string) => {
  const around = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_, i) => `line ${String(from + i)}\n`).join('');
  return { at: at - 3, now: `${around(at - 3, at - 1)}${is}\n${around(at + 1, at + 3)}`, was: `${around(at - 3, at - 1)}${was}\n${around(at + 1, at + 3)}` };
};

export function repositoryCases(its: Where): void {
  where = its;

  describe('a commit of what was chosen', () => {
    it('those files, as they are; the others stay uncommitted, and what was staged beside them stays staged', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n', 'gone.txt': 'g\n', 'old 名.txt': lines(30), 'staged.txt': 's\n' });
      put('a.txt', 'A\n');
      put('b.txt', 'B\n');
      put('新/new.txt', 'n\n');
      put('staged.txt', 'S\n');
      rmSync(join(project, 'gone.txt'));
      renameSync(join(project, 'old 名.txt'), join(project, 'renamed.txt'));
      git('add', 'staged.txt');
      const done = await acts.commit(project, [pick('a.txt'), pick('gone.txt'), pick('renamed.txt', { from: 'old 名.txt' }), pick('新/new.txt')], 'Change some\n\nWhy it was.\n# not a comment');
      expect(done).toMatchObject({ ok: true, subject: 'Change some' });
      expect(git('-c', 'core.quotePath=false', 'show', '--name-status', '-M', '--format=%B', 'HEAD').split('\n')).toEqual(['Change some', '', 'Why it was.', '# not a comment', '', '', 'M\ta.txt', 'D\tgone.txt', 'R100\told 名.txt\trenamed.txt', 'A\t新/new.txt']);
      expect(git('status', '--porcelain').split('\n')).toEqual([' M b.txt', 'M  staged.txt']);
      expect(readdirSync(join(project, '.git')).filter((name) => name.startsWith('sccode'))).toEqual([]);
    });

    it('a part of a file: the stretches left out stay in the file, uncommitted; its ends and its mark stay as they are', async () => {
      const { project, git, put, pick, has, acts } = setup({ 'long.txt': `\ufeff${lines(40)}`.replaceAll('\n', '\r\n') });
      git('config', 'core.autocrlf', 'false');
      const now = `\ufeff${lines(40, { 10: 'TEN', 30: 'THIRTY' })}`.replaceAll('\n', '\r\n');
      put('long.txt', now);
      const done = await acts.commit(project, [pick('long.txt', { without: [stretch(30, 'THIRTY', 'line 30')] })], 'Ten');
      expect(done).toMatchObject({ ok: true });
      expect(execFileSync('git', ['cat-file', 'blob', 'HEAD:long.txt'], { cwd: project }).toString('utf8')).toBe(`\ufeff${lines(40, { 10: 'TEN' })}`.replaceAll('\n', '\r\n'));
      expect(has('long.txt')).toBe(now);
      expect(git('diff', '--numstat')).toBe('1\t1\tlong.txt');
      expect(git('diff', '--cached', '--name-only')).toBe('');
    });

    it('a part of a file in GBK: what is committed is in GBK too', async () => {
      const { project, git, pick, acts } = setup({ 'b.txt': 'b\n' });
      const of = (word: string, end: string): Buffer => Buffer.concat([Buffer.from(word, 'hex'), Buffer.from(`\n${lines(10)}`), Buffer.from(end, 'hex'), Buffer.from('\n')]);
      writeFileSync(join(project, 'old.txt'), of('c4e3bac3', 'd6d0cec4'));
      git('add', 'old.txt');
      git('commit', '-qm', 'Old');
      writeFileSync(join(project, 'old.txt'), of('d4d9bcfb', 'c4bfc2bc'));
      expect(await acts.commit(project, [pick('old.txt', { without: [{ at: 12, now: '目录\n', was: '中文\n' }] })], 'One')).toMatchObject({ ok: true });
      expect(execFileSync('git', ['cat-file', 'blob', 'HEAD:old.txt'], { cwd: project })).toEqual(of('d4d9bcfb', 'd6d0cec4'));
    });

    it('what the person staged by hand of a file, and not the rest of it', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'one\ntwo\n' });
      put('a.txt', 'ONE\ntwo\n');
      git('add', 'a.txt');
      put('a.txt', 'ONE\nTWO\n');
      expect(await acts.look(project)).toMatchObject({ staged: ['a.txt'], partly: ['a.txt'] });
      expect(await acts.commit(project, [pick('a.txt', { staged: true })], 'One')).toMatchObject({ ok: true });
      expect(git('show', 'HEAD:a.txt')).toBe('ONE\ntwo');
      expect(git('status', '--porcelain')).toBe(' M a.txt');
    });

    it('a file changed in the same second as the index, to the same length, is seen as changed', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n' });
      const then = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
      utimesSync(join(project, 'a.txt'), then, then);
      git('update-index', '--refresh');
      put('a.txt', 'A\n');
      for (const path of ['a.txt', '.git/index']) utimesSync(join(project, path), then, then);
      expect(await acts.commit(project, [pick('a.txt')], 'One')).toMatchObject({ ok: true });
      expect(git('show', 'HEAD:a.txt')).toBe('A');
    });

    it('one the repository ignores, staged all the same; but nothing of an ignored folder that stands where a file was', async () => {
      const { project, git, put, pick, acts } = setup({ '.gitignore': 'dist\n*.log\n', 'a.txt': 'a\n' });
      writeFileSync(join(project, 'dist'), 'a file\n');
      git('add', '-f', 'dist');
      git('commit', '-qm', 'dist');
      rmSync(join(project, 'dist'));
      put('dist/bundle.js', 'built\n');
      put('kept.log', 'kept\n');
      put('other.log', 'not staged\n');
      git('add', '-f', 'kept.log');
      put('a.txt', 'A\n');
      expect(await acts.commit(project, [pick('a.txt'), pick('dist'), pick('kept.log')], 'All')).toMatchObject({ ok: true });
      expect(git('show', '--name-status', '--format=', 'HEAD').split('\n')).toEqual(['M\ta.txt', 'D\tdist', 'A\tkept.log']);
      expect(git('status', '--porcelain')).toBe('');
    });

    it('one taken out of the repository and ignored from now on is out of it, and stays on the disk as it is', async () => {
      const { project, git, put, pick, has, acts } = setup({ 'keys.env': 'KEY=1\n', 'a.txt': 'a\n' });
      git('rm', '-q', '--cached', 'keys.env');
      put('.gitignore', 'keys.env\n');
      put('keys.env', 'KEY=2\n');
      expect(await acts.commit(project, [pick('.gitignore'), pick('keys.env')], 'Out')).toMatchObject({ ok: true });
      expect(git('show', '--name-status', '--format=', 'HEAD').split('\n')).toEqual(['A\t.gitignore', 'D\tkeys.env']);
      expect([has('keys.env'), git('ls-files').split('\n'), git('status', '--porcelain')]).toEqual(['KEY=2\n', ['.gitignore', 'a.txt'], '']);
    });

    it('a folder of files with a file in its place', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n', 'docs/one.txt': '1\n', 'docs/two.txt': '2\n' });
      rmSync(join(project, 'docs'), { recursive: true });
      put('docs', 'one file\n');
      expect(await acts.commit(project, [pick('docs/one.txt'), pick('docs/two.txt'), pick('docs')], 'One')).toMatchObject({ ok: true });
      expect(git('show', '--name-status', '--no-renames', '--format=', 'HEAD').split('\n')).toEqual(['A\tdocs', 'D\tdocs/one.txt', 'D\tdocs/two.txt']);
      expect(git('status', '--porcelain')).toBe('');
    });

    it('a file that changed after it was listed: nothing is committed, and it is said which', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      put('a.txt', 'A\n');
      put('b.txt', 'B\n');
      const chosen = [pick('a.txt'), pick('b.txt')];
      put('b.txt', 'changed again\n');
      expect(await acts.commit(project, chosen, 'Both')).toMatchObject({ ok: false, why: 'changed', paths: ['b.txt'] });
      expect(git('log', '--format=%s')).toBe('start');
    });

    it('a project that is a folder of a repository: only its own files, by their names in it', async () => {
      const { project, git, put, acts } = setup({ 'top.txt': 't\n', 'sub/a.txt': 'a\n' });
      put('top.txt', 'T\n');
      put('sub/a.txt', 'A\n');
      put('sub/b.txt', 'b\n');
      git('add', 'top.txt');
      const sub = join(project, 'sub');
      expect(await acts.look(sub)).toMatchObject({ staged: [] });
      expect(await acts.commit(sub, ['a.txt', 'b.txt'].map((path) => ({ path, stamp: stampOf(join(sub, path)) })), 'In sub')).toMatchObject({ ok: true });
      expect(git('show', '--name-only', '--format=', 'HEAD').split('\n')).toEqual(['sub/a.txt', 'sub/b.txt']);
      expect(git('status', '--porcelain')).toBe('M  top.txt');
    });

    it('the first commit of all', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n' });
      rmSync(join(project, '.git'), { recursive: true });
      git('init', '-q');
      put('b.txt', 'b\n');
      expect(await acts.look(project)).toMatchObject({ branch: 'main', staged: [] });
      expect(await acts.commit(project, [pick('a.txt')], 'First')).toMatchObject({ ok: true });
      expect(git('status', '--porcelain')).toBe('?? b.txt');
      const last = (await acts.look(project))!.last!;
      expect(last).toMatchObject({ subject: 'First', undo: true });
      expect(await acts.uncommit(project, last.commit)).toMatchObject({ ok: true, message: 'First' });
      expect(git('status', '--porcelain').split('\n')).toEqual(['A  a.txt', '?? b.txt']);
    });
  });

  describe('the person\'s hooks', () => {
    it('run; one that refuses leaves everything as it was, and what it said comes back', async () => {
      const { project, git, put, hook, pick, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      hook('pre-commit', 'echo "lint: a.txt:1 no capitals"; git diff --cached --name-only; exit 1');
      put('a.txt', 'A\n');
      put('b.txt', 'B\n');
      git('add', 'b.txt');
      const done = await acts.commit(project, [pick('a.txt')], 'Capitals');
      expect(done).toMatchObject({ ok: false, why: 'git' });
      expect(done.said).toBe('lint: a.txt:1 no capitals\na.txt');
      expect(git('log', '--format=%s')).toBe('start');
      expect(git('status', '--porcelain').split('\n')).toEqual([' M a.txt', 'M  b.txt']);
    });

    it('one that formats and stages again: what it made is what is committed', async () => {
      const { project, git, put, hook, pick, has, acts } = setup({ 'a.txt': 'a\n' });
      hook('pre-commit', 'printf "formatted\\n" > a.txt; git add a.txt; echo tidy');
      put('a.txt', 'A\n');
      const done = await acts.commit(project, [pick('a.txt')], 'Formatted');
      expect(done).toMatchObject({ ok: true, said: expect.stringContaining('tidy') as unknown });
      expect([git('show', 'HEAD:a.txt'), has('a.txt'), git('status', '--porcelain')]).toEqual(['formatted', 'formatted\n', '']);
    });

    it('one that goes on and on can be stopped; meanwhile another act is refused', async () => {
      const { project, git, put, hook, pick, acts } = setup({ 'a.txt': 'a\n' });
      hook('pre-commit', `echo began > began.txt; ${AND_ON}`);
      put('a.txt', 'A\n');
      const committing = acts.commit(project, [pick('a.txt')], 'Slow');
      for (let at = 0; at < 400 && !existsSync(join(project, 'began.txt')); at += 1) await new Promise((next) => setTimeout(next, 50));
      expect(await acts.commit(project, [pick('a.txt')], 'Other')).toMatchObject({ ok: false, why: 'busy' });
      expect(acts.stop(project)).toBe(true);
      expect(await committing).toMatchObject({ ok: false, why: 'stopped' });
      expect(git('log', '--format=%s')).toBe('start');
      expect(acts.stop(project)).toBe(false);
    });

    it('stopped, it is over at once, also when something it had started lives on and holds the output open', async () => {
      const { project, put, hook, pick, acts } = setup({ 'a.txt': 'a\n' });
      const apart = `require('node:child_process').spawn(process.execPath, ['-e', "setTimeout(() => require('node:fs').writeFileSync('late.txt', ''), 4000)"], { detached: true, stdio: 'inherit' }).unref(); require('node:fs').writeFileSync('began.txt', '')`;
      writeFileSync(join(project, 'apart.cjs'), apart);
      hook('pre-commit', `"${process.execPath}" apart.cjs; ${AND_ON}`);
      put('a.txt', 'A\n');
      const committing = acts.commit(project, [pick('a.txt')], 'Slow');
      for (let at = 0; at < 400 && !existsSync(join(project, 'began.txt')); at += 1) await new Promise((next) => setTimeout(next, 50));
      expect(acts.stop(project)).toBe(true);
      expect(await committing).toMatchObject({ ok: false, why: 'stopped' });
      expect(existsSync(join(project, 'late.txt'))).toBe(false);
      // It ends by itself; its folder is not taken away under it.
      for (let at = 0; at < 200 && !existsSync(join(project, 'late.txt')); at += 1) await new Promise((next) => setTimeout(next, 50));
    });
  });

  describe('a merge under way', () => {
    const merging = () => {
      const its = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      its.git('switch', '-qc', 'other');
      its.put('a.txt', 'theirs\n');
      its.put('b.txt', 'theirs\n');
      its.git('commit', '-qam', 'other');
      its.git('switch', '-q', 'main');
      its.put('a.txt', 'ours\n');
      its.git('commit', '-qam', 'ours');
      expect(() => its.git('merge', 'other')).toThrow();
      return its;
    };
    it('with conflicts nothing is committed; with some files left out neither; whole, it is the merge', async () => {
      const { project, git, put, pick, acts } = merging();
      expect(await acts.look(project)).toMatchObject({ doing: 'merge', conflicts: ['a.txt'] });
      expect(await acts.commit(project, [pick('a.txt'), pick('b.txt')], 'Merge')).toMatchObject({ ok: false, why: 'conflicts', paths: ['a.txt'] });
      put('a.txt', 'both\n');
      git('add', 'a.txt');
      put('b.txt', 'more\n');
      expect(await acts.commit(project, [pick('a.txt')], 'Merge')).toMatchObject({ ok: false, why: 'whole' });
      expect(await acts.commit(project, [pick('a.txt'), pick('b.txt')], 'Merge')).toMatchObject({ ok: true });
      expect(git('log', '-1', '--format=%P').split(' ')).toHaveLength(2);
      expect([git('show', 'HEAD:a.txt'), git('show', 'HEAD:b.txt'), git('status', '--porcelain')]).toEqual(['both', 'more', '']);
      // A merge taken apart would lose that it was one.
      expect((await acts.look(project))!.last).not.toHaveProperty('undo');
    });

    it('with files the other side took away or gave another name: drafted from and committed whole', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n', 'gone.txt': 'g\n', 'old.txt': lines(30), 'mine.txt': 'm\n' });
      git('switch', '-qc', 'other');
      put('a.txt', 'theirs\n');
      git('rm', '-q', 'gone.txt');
      git('mv', 'old.txt', 'new.txt');
      git('commit', '-qam', 'other');
      git('switch', '-q', 'main');
      put('a.txt', 'ours\n');
      git('commit', '-qam', 'ours');
      expect(() => git('merge', 'other')).toThrow();
      put('a.txt', 'both\n');
      expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: true });
      // One taken away here as well, and not staged.
      rmSync(join(project, 'mine.txt'));
      const chosen = [pick('a.txt'), pick('gone.txt'), pick('new.txt', { from: 'old.txt' }), pick('mine.txt')];
      expect((await acts.about(project, chosen)).changes).toMatch(/\+both[\s\S]*deleted file/);
      expect(await acts.commit(project, chosen, 'Merge')).toMatchObject({ ok: true });
      expect(git('ls-tree', '-r', '--name-only', 'HEAD').split('\n')).toEqual(['a.txt', 'new.txt']);
      expect([git('log', '-1', '--format=%P').split(' ').length, git('status', '--porcelain')]).toEqual([2, '']);
    });

    it('settled as it was on this side, it has no change left and is committed all the same', async () => {
      const { project, git, put, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      git('switch', '-qc', 'other');
      put('a.txt', 'theirs\n');
      git('commit', '-qam', 'other');
      git('switch', '-q', 'main');
      put('a.txt', 'ours\n');
      git('commit', '-qam', 'ours');
      expect(() => git('merge', 'other')).toThrow();
      put('a.txt', 'ours\n');
      expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: true });
      expect(git('status', '--porcelain')).toBe('');
      expect(await acts.look(project)).toMatchObject({ doing: 'merge', conflicts: [] });
      // What is on the disk and not in it would be lost from it.
      put('b.txt', 'more\n');
      expect(await acts.commit(project, [], 'Merge')).toMatchObject({ ok: false, why: 'whole' });
      git('checkout', '-q', 'b.txt');
      expect(await acts.commit(project, [], 'Merge')).toMatchObject({ ok: true, subject: 'Merge' });
      expect([git('log', '-1', '--format=%P').split(' ').length, git('show', 'HEAD:a.txt'), git('status', '--porcelain')]).toEqual([2, 'ours', '']);
      expect(await acts.look(project)).not.toHaveProperty('doing');
      expect(await acts.commit(project, [], 'Nothing')).toMatchObject({ ok: false, why: 'nothing' });
    });

    it('one commit picked or taken back with nothing left of it is no commit', async () => {
      for (const doing of ['cherry-pick', 'revert'] as const) {
        const { project, git, put, acts } = setup({ 'a.txt': 'a\n' });
        git('switch', '-qc', 'other');
        put('a.txt', 'theirs\n');
        git('commit', '-qam', 'other');
        if (doing === 'cherry-pick') git('switch', '-q', 'main');
        put('a.txt', 'ours\n');
        git('commit', '-qam', 'ours');
        expect(() => git(doing, ...(doing === 'revert' ? ['--no-edit', 'HEAD~1'] : ['other']))).toThrow();
        put('a.txt', 'ours\n');
        expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: true });
        expect(await acts.look(project)).toMatchObject({ doing, conflicts: [] });
        expect(await acts.commit(project, [], 'Rest')).toMatchObject({ ok: false, said: '', why: 'nothing' });
      }
    });
  });

  describe('a commit taken back', () => {
    it('while it is the last one, made here and not pushed: its changes are uncommitted again, its words come back', async () => {
      const { project, git, put, pick, has, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' }, { remote: true });
      expect((await acts.look(project))!.last).toMatchObject({ subject: 'start' });
      expect((await acts.look(project))!.last).not.toHaveProperty('undo');
      put('a.txt', 'A\n');
      put('b.txt', 'B\n');
      const { commit } = await acts.commit(project, [pick('a.txt')], 'One\n\nAnd why.');
      expect((await acts.look(project))!.last).toMatchObject({ commit, subject: 'One', undo: true });
      expect(await acts.uncommit(project, commit!)).toMatchObject({ ok: true, message: 'One\n\nAnd why.' });
      expect([git('log', '--format=%s'), has('a.txt')]).toEqual(['start', 'A\n']);
      expect(git('status', '--porcelain').split('\n')).toEqual(['M  a.txt', ' M b.txt']);
      // Not one that is no longer the last, nor one that was pushed.
      const again = await acts.commit(project, [pick('a.txt')], 'One');
      git('commit', '-qam', 'by someone else');
      expect(await acts.uncommit(project, again.commit!)).toMatchObject({ ok: false, why: 'moved' });
      put('b.txt', 'BB\n');
      const pushed = await acts.commit(project, [pick('b.txt')], 'Two');
      git('push', '-q');
      expect((await acts.look(project))!.last).not.toHaveProperty('undo');
      expect(await acts.uncommit(project, pushed.commit!)).toMatchObject({ ok: false, why: 'pushed' });
    });
  });

  describe('a push', () => {
    it('says where it goes and what goes, then goes there', async () => {
      const { root, project, env, git, put, pick, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      expect(await acts.look(project)).toMatchObject({ branch: 'main', remotes: ['origin'], to: { remote: 'origin', branch: 'main' }, follows: true, ahead: 0, behind: 0, outgoing: [] });
      put('a.txt', 'A\n');
      await acts.commit(project, [pick('a.txt')], 'One');
      const now = (await acts.look(project))!;
      expect(now).toMatchObject({ ahead: 1, outgoing: [{ subject: 'One' }] });
      expect(await acts.push(project, { commit: now.last!.commit, remote: 'origin', branch: 'main' })).toMatchObject({ ok: true });
      expect(execFileSync('git', ['log', '-1', '--format=%s', 'main'], { cwd: join(root, 'remote.git'), env, encoding: 'utf8' })).toBe('One\n');
      expect(await acts.look(project)).toMatchObject({ ahead: 0 });
      expect(git('status', '--porcelain')).toBe('');
    });

    it('a branch nothing follows yet: it is not followed unless asked for', async () => {
      const { project, git, put, pick, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      expect(await acts.move(project, { branch: 'fix/one', create: true })).toMatchObject({ ok: true });
      put('a.txt', 'A\n');
      const { commit } = await acts.commit(project, [pick('a.txt')], 'One');
      const now = (await acts.look(project))!;
      expect(now).toMatchObject({ branch: 'fix/one', to: { remote: 'origin', branch: 'fix/one' }, ahead: 1, outgoing: [{ subject: 'One' }] });
      expect(now).not.toHaveProperty('follows');
      expect(await acts.push(project, { commit: commit!, remote: 'origin', branch: 'fix/one' })).toMatchObject({ ok: true });
      expect(await acts.look(project)).not.toHaveProperty('follows');
      expect(await acts.push(project, { commit: commit!, remote: 'origin', branch: 'fix/one', follow: true })).toMatchObject({ ok: true });
      expect(await acts.look(project)).toMatchObject({ follows: true, ahead: 0 });
      expect(git('rev-parse', '--abbrev-ref', 'fix/one@{upstream}')).toBe('origin/fix/one');
    });

    it('never over what is there: refused, in git\'s own words, and the remote as it was', async () => {
      const { root, project, env, git, put, pick, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      execFileSync('git', ['clone', '-q', join(root, 'remote.git'), join(root, 'other')], { env });
      writeFileSync(join(root, 'other/a.txt'), 'theirs\n');
      execFileSync('git', ['commit', '-qam', 'theirs'], { cwd: join(root, 'other'), env });
      execFileSync('git', ['push', '-q'], { cwd: join(root, 'other'), env, stdio: 'ignore' });
      put('a.txt', 'ours\n');
      const { commit } = await acts.commit(project, [pick('a.txt')], 'ours');
      // The person's settings may say a push goes over what is there: not from here.
      git('config', 'remote.origin.push', '+refs/heads/main:refs/heads/main');
      const pushed = await acts.push(project, { commit: commit!, remote: 'origin', branch: 'main' });
      expect(pushed).toMatchObject({ ok: false, why: 'behind' });
      expect(pushed.said).toContain('rejected');
      expect(execFileSync('git', ['log', '-1', '--format=%s', 'main'], { cwd: join(root, 'remote.git'), env, encoding: 'utf8' })).toBe('theirs\n');
    });

    it('only what was said: a commit made meanwhile is not taken along; a remote that is not the repository\'s is none', async () => {
      const { project, git, put, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      const { last } = (await acts.look(project))!;
      put('a.txt', 'A\n');
      git('commit', '-qam', 'meanwhile');
      expect(await acts.push(project, { commit: last!.commit, remote: 'origin', branch: 'main' })).toMatchObject({ ok: false, why: 'moved' });
      await expect(acts.push(project, { commit: git('rev-parse', 'HEAD'), remote: '--mirror', branch: 'main' })).rejects.toThrow('no remote');
      await expect(acts.push(project, { commit: git('rev-parse', 'HEAD'), remote: 'origin', branch: '--force' })).rejects.toThrow('not a name');
    });
  });

  describe('a pull', () => {
    /** The same repository in another's hands: `theirs` commits and pushes there. */
    const shared = (files: Readonly<Record<string, string | Buffer>>) => {
      const its = setup(files, { remote: true });
      const other = join(its.root, 'other');
      execFileSync('git', ['clone', '-q', join(its.root, 'remote.git'), other], { env: its.env });
      const theirs = (subject: string, changes: Readonly<Record<string, string | undefined>>): string => {
        const at = (...args: string[]): string => execFileSync('git', args, { cwd: other, env: its.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
        for (const [path, content] of Object.entries(changes)) content === undefined ? rmSync(join(other, path)) : (mkdirSync(join(other, path, '..'), { recursive: true }), writeFileSync(join(other, path), content));
        at('add', '-Af');
        at('commit', '-qm', subject);
        at('push', '-q');
        return at('rev-parse', 'HEAD');
      };
      return { ...its, theirs };
    };

    it('what would come in is heard first, and nothing changes by hearing it; then the branch moves on to it', async () => {
      const { project, git, has, theirs, acts } = shared({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      theirs('One', { 'a.txt': 'A\n' });
      const tip = theirs('Two', { 'new.txt': 'n\n' });
      expect((await acts.look(project))!.pull).toMatchObject({ count: 0 });
      expect(await acts.look(project)).not.toHaveProperty('heard');
      expect(await acts.fetch(project)).toMatchObject({ ok: true });
      const now = (await acts.look(project))!;
      expect(now).toMatchObject({ ahead: 0, behind: 2, pull: { remote: 'origin', branch: 'main', commit: tip, count: 2, forward: true, incoming: [{ subject: 'Two', by: 'Person' }, { subject: 'One' }] } });
      expect(Date.now() - Date.parse(now.heard!)).toBeLessThan(60_000);
      expect(has('a.txt')).toBe('a\n');
      expect(await acts.pull(project, tip)).toMatchObject({ ok: true, commit: tip });
      expect([has('a.txt'), has('new.txt'), git('rev-parse', 'HEAD'), git('status', '--porcelain')]).toEqual(['A\n', 'n\n', tip, '']);
      expect(await acts.look(project)).toMatchObject({ behind: 0, pull: { count: 0 } });
    });

    it('a folder of files comes where a file was', async () => {
      const { project, git, has, theirs, acts } = shared({ 'a.txt': 'a\n', docs: 'one file\n' });
      theirs('One', { docs: undefined });
      const tip = theirs('Two', { 'docs/one.txt': '1\n' });
      await acts.fetch(project);
      expect(await acts.pull(project, tip)).toMatchObject({ ok: true, commit: tip });
      expect([has('docs/one.txt'), git('status', '--porcelain')]).toEqual(['1\n', '']);
    });

    it('what was listed and no more, also when more has been heard of since', async () => {
      const { project, git, theirs, acts } = shared({ 'a.txt': 'a\n' });
      const listed = theirs('One', { 'a.txt': 'A\n' });
      await acts.fetch(project);
      theirs('Two', { 'a.txt': 'AA\n' });
      await acts.fetch(project);
      expect(await acts.pull(project, listed)).toMatchObject({ ok: true });
      expect(git('rev-parse', 'HEAD')).toBe(listed);
      expect((await acts.look(project))!.pull).toMatchObject({ count: 1, incoming: [{ subject: 'Two' }] });
      expect(await acts.pull(project, '0'.repeat(40))).toMatchObject({ ok: false, why: 'moved' });
    });

    it('with commits on both sides it is a merge, whatever the settings say of pulling; what is not in its way stays uncommitted', async () => {
      const { project, git, put, pick, has, theirs, acts } = shared({ 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' });
      for (const [name, value] of [['pull.rebase', 'true'], ['merge.ff', 'only'], ['branch.main.mergeoptions', '--no-commit']]) git('config', name!, value!);
      const tip = theirs('Theirs', { 'a.txt': 'A\n' });
      put('b.txt', 'B\n');
      await acts.commit(project, [pick('b.txt')], 'Ours');
      put('c.txt', 'not committed\n');
      await acts.fetch(project);
      expect(await acts.look(project)).toMatchObject({ ahead: 1, behind: 1, pull: { forward: false, count: 1 } });
      expect(await acts.pull(project, tip)).toMatchObject({ ok: true });
      expect([has('a.txt'), has('b.txt'), has('c.txt'), git('log', '-1', '--format=%s'), git('status', '--porcelain')]).toEqual(['A\n', 'B\n', 'not committed\n', "Merge remote-tracking branch 'origin/main'", ' M c.txt']);
      expect(await acts.look(project)).toMatchObject({ ahead: 2, behind: 0 });
    });

    it('never over a file not committed, not one git ignores either, even where the settings would put them aside: they are named, and nothing is touched', async () => {
      const { project, git, put, has, theirs, acts } = shared({ 'a.txt': 'a\n', 'b.txt': 'b\n', '.gitignore': '.env\n' });
      git('config', 'merge.autoStash', 'true');
      const tip = theirs('Theirs', { 'a.txt': 'A\n', '.env': 'theirs\n', '新.txt': 'theirs\n' });
      await acts.fetch(project);
      const was = git('rev-parse', 'HEAD');
      put('a.txt', 'mine\n');
      put('.env', 'mine\n');
      put('新.txt', 'mine\n');
      put('b.txt', 'mine\n');
      expect(await acts.pull(project, tip)).toMatchObject({ ok: false, why: 'in-the-way', paths: ['.env', 'a.txt', '新.txt'] });
      expect([has('a.txt'), has('.env'), has('新.txt'), has('b.txt'), git('rev-parse', 'HEAD'), git('stash', 'list')]).toEqual(['mine\n', 'mine\n', 'mine\n', 'mine\n', was, '']);
      // A merge begins from nothing staged; to move on, what is staged elsewhere is not in the way.
      git('checkout', '-q', 'a.txt');
      for (const path of ['.env', '新.txt']) rmSync(join(project, path));
      git('add', 'b.txt');
      expect(await acts.pull(project, tip)).toMatchObject({ ok: true });
      expect(git('status', '--porcelain')).toBe('M  b.txt');
      const next = theirs('More', { 'a.txt': 'AA\n' });
      git('commit', '-qm', 'Ours');
      put('.gitignore', 'x\n');
      git('add', '.gitignore');
      await acts.fetch(project);
      expect(await acts.pull(project, next)).toMatchObject({ ok: false, why: 'in-the-way', paths: ['.gitignore'] });
    });

    it('a conflict is said with its files; back to before, all is as it was, what was not committed too', async () => {
      const { project, git, put, pick, has, theirs, acts } = shared({ 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' });
      const tip = theirs('Theirs', { 'a.txt': 'theirs\n', 'b.txt': 'theirs\n' });
      put('a.txt', 'ours\n');
      const { commit } = await acts.commit(project, [pick('a.txt')], 'Ours');
      put('c.txt', 'not committed\n');
      await acts.fetch(project);
      expect(await acts.pull(project, tip)).toMatchObject({ ok: false, why: 'conflicts', paths: ['a.txt'] });
      expect(await acts.look(project)).toMatchObject({ doing: 'merge', conflicts: ['a.txt'], message: "Merge remote-tracking branch 'origin/main'" });
      expect(has('a.txt')).toContain('>>>>>>> origin/main\n');
      expect((await acts.look(project))!.last).not.toHaveProperty('undo');
      expect(await acts.pull(project, tip)).toMatchObject({ ok: false, why: 'doing' });
      expect(await acts.unmerge(project)).toMatchObject({ ok: true });
      expect([git('rev-parse', 'HEAD'), has('a.txt'), has('b.txt'), has('c.txt'), git('status', '--porcelain')]).toEqual([commit, 'ours\n', 'b\n', 'not committed\n', ' M c.txt']);
      expect(await acts.look(project)).not.toHaveProperty('doing');
      expect(await acts.unmerge(project)).toMatchObject({ ok: false, why: 'moved' });
      // Settled instead, it is committed with the words git has ready. With a mark left in it, a file is not settled.
      git('checkout', '-q', 'c.txt');
      await acts.pull(project, tip);
      expect(await acts.look(project)).not.toHaveProperty('unmarked');
      expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: false, why: 'conflicts', paths: ['a.txt'] });
      expect(await acts.resolve(project, 'b.txt')).toMatchObject({ ok: false, why: 'moved' });
      put('a.txt', 'both\n');
      expect(await acts.look(project)).toMatchObject({ conflicts: ['a.txt'], unmarked: ['a.txt'] });
      expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: true });
      expect(await acts.look(project)).toMatchObject({ doing: 'merge', conflicts: [] });
      expect(await acts.commit(project, [pick('a.txt'), pick('b.txt')], (await acts.look(project))!.message!)).toMatchObject({ ok: true });
      expect(await acts.look(project)).toMatchObject({ ahead: 2, behind: 0 });
    });

    it('a file one side changed and the other took away is settled as it stands, gone or there', async () => {
      for (const keep of [true, false]) {
        const { project, git, theirs, acts } = shared({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
        theirs('Changed', { 'a.txt': 'A\n' });
        git('rm', '-q', 'a.txt');
        git('commit', '-qm', 'Gone');
        await acts.fetch(project);
        expect(await acts.pull(project, (await acts.look(project))!.pull!.commit)).toMatchObject({ ok: false, why: 'conflicts', paths: ['a.txt'] });
        expect(await acts.look(project)).toMatchObject({ conflicts: ['a.txt'], unmarked: ['a.txt'] });
        if (!keep) rmSync(join(project, 'a.txt'));
        expect(await acts.resolve(project, 'a.txt')).toMatchObject({ ok: true });
        expect([(await acts.look(project))!.conflicts, git('ls-files')]).toEqual([[], keep ? 'a.txt\nb.txt' : 'b.txt']);
      }
    });

    it('a project that is a folder of the repository: its conflicts are found, read and settled as the files they are', async () => {
      const { project, git, put, theirs, acts } = shared({ 'web/a.txt': 'a\n', 'b.txt': 'b\n' });
      const web = join(project, 'web');
      theirs('Theirs', { 'web/a.txt': 'theirs\n' });
      put('web/a.txt', 'ours\n');
      git('commit', '-qam', 'Ours');
      await acts.fetch(web);
      expect(await acts.pull(web, (await acts.look(web))!.pull!.commit)).toMatchObject({ ok: false, why: 'conflicts', paths: ['web/a.txt'] });
      const stopped = (await acts.look(web))!;
      expect(stopped).toMatchObject({ under: 'web/', conflicts: ['web/a.txt'] });
      expect(stopped).not.toHaveProperty('unmarked');
      expect(await acts.resolve(web, 'web/a.txt')).toMatchObject({ ok: false, why: 'conflicts' });
      put('web/a.txt', 'both\n');
      expect(await acts.look(web)).toMatchObject({ unmarked: ['web/a.txt'] });
      expect(await acts.resolve(web, 'web/a.txt')).toMatchObject({ ok: true });
      expect(await acts.look(web)).toMatchObject({ doing: 'merge', conflicts: [] });
      expect(await acts.look(project)).not.toHaveProperty('under');
    });

    it('a remote that does not answer is said in git\'s words; asked by nobody, it is not asked again at once', async () => {
      const { root, project, git, theirs, acts } = shared({ 'a.txt': 'a\n' });
      renameSync(join(root, 'remote.git'), join(root, 'gone.git'));
      const did = await acts.fetch(project, { quiet: true });
      expect(did).toMatchObject({ ok: false, why: 'git' });
      expect(did.said).toContain('remote.git');
      expect(await acts.look(project)).not.toHaveProperty('heard');
      renameSync(join(root, 'gone.git'), join(root, 'remote.git'));
      theirs('One', { 'a.txt': 'A\n' });
      await acts.fetch(project, { quiet: true });
      expect((await acts.look(project))!.pull).toMatchObject({ count: 0 });
      // Asked by the person, it is.
      await Promise.all([acts.fetch(project), acts.fetch(project, { quiet: true })]);
      expect((await acts.look(project))!.pull).toMatchObject({ count: 1 });
      // A branch the remote does not have, and a repository without a remote, have nothing to take in.
      git('switch', '-qc', 'own');
      expect(await acts.look(project)).not.toHaveProperty('pull');
      git('remote', 'remove', 'origin');
      expect(await acts.fetch(project)).toMatchObject({ ok: true });
    });

    it('asked by the person while nobody\'s asking still goes on, it can be stopped', async () => {
      const { root, project, git, acts } = shared({ 'a.txt': 'a\n' });
      // Paths as a shell reads them on every system.
      const [began, go, slow] = ['began', 'go', 'slow.sh'].map((name) => join(root, name).replaceAll('\\', '/')) as [string, string, string];
      writeFileSync(slow, `#!/bin/sh\necho >> '${began}'\nn=0; while [ $n -lt 300 ] && [ ! -e '${go}' ]; do sleep 0.1; n=$((n+1)); done\nexit 1\n`, { mode: 0o755 });
      git('config', 'remote.origin.uploadpack', `'${slow}'`);
      const quiet = acts.fetch(project, { quiet: true });
      for (let at = 0; at < 400 && !existsSync(began); at += 1) await new Promise((next) => setTimeout(next, 50));
      const pressed = acts.fetch(project);
      for (let at = 0; at < 100 && !acts.stop(project); at += 1) await new Promise((next) => setTimeout(next, 50));
      const first = await Promise.race([pressed, quiet.then(() => 'the other'), new Promise((next) => setTimeout(next, 3000, 'neither'))]);
      writeFileSync(go, '');
      expect(first).toEqual({ ok: false, said: '', why: 'stopped' });
      expect(await quiet).toMatchObject({ ok: false, why: 'git' });
      expect(readFileSync(began, 'utf8')).toBe('\n');
    });

    it('comes from the branch it follows, also where a push goes elsewhere', async () => {
      const { root, project, env, git, put, pick, theirs, acts } = shared({ 'a.txt': 'a\n' });
      execFileSync('git', ['init', '-q', '--bare', join(root, 'fork.git')], { env });
      git('remote', 'add', 'fork', join(root, 'fork.git'));
      git('config', 'remote.pushDefault', 'fork');
      git('switch', '-qc', 'fix', '--track', 'origin/main');
      const tip = theirs('One', { 'a.txt': 'A\n' });
      await acts.fetch(project);
      expect(await acts.look(project)).toMatchObject({ to: { remote: 'fork' }, pull: { remote: 'origin', branch: 'main', count: 1 } });
      put('b.txt', 'b\n');
      await acts.commit(project, [pick('b.txt')], 'Ours');
      expect(await acts.pull(project, tip)).toMatchObject({ ok: true });
      expect(git('log', '-1', '--format=%s')).toBe("Merge remote-tracking branch 'origin/main' into fix");
    });
  });

  describe('branches', () => {
    it('the latest first, those only the remote has after them; where each is', async () => {
      const { root, project, env, git, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      git('branch', 'mine');
      git('worktree', 'add', '-q', join(root, 'copy'), '-b', 'elsewhere');
      git('push', '-q', 'origin', 'main:theirs');
      git('fetch', '-q');
      execFileSync('git', ['remote', 'set-head', 'origin', 'main'], { cwd: project, env });
      const { branches } = (await acts.branches(project))!;
      expect(branches.map(({ name, remote, current, elsewhere }) => [name, remote, current, elsewhere]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1))).toEqual([
        ['elsewhere', undefined, undefined, join(root, 'copy')],
        ['main', undefined, true, undefined],
        ['mine', undefined, undefined, undefined],
        ['theirs', 'origin', undefined, undefined],
      ]);
    });

    it('gone to with what is not committed, when it does not stand in the way; named, when it does, and nothing is touched', async () => {
      const { project, git, put, has, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
      git('switch', '-qc', 'other');
      put('a.txt', 'other\n');
      git('commit', '-qam', 'other');
      git('switch', '-q', 'main');
      put('b.txt', 'B\n');
      expect(await acts.move(project, { branch: 'other' })).toMatchObject({ ok: true });
      expect([git('branch', '--show-current'), has('a.txt'), has('b.txt')]).toEqual(['other', 'other\n', 'B\n']);
      expect(await acts.move(project, { branch: 'main' })).toMatchObject({ ok: true });
      put('a.txt', 'mine\n');
      put('新.txt', 'n\n');
      expect(await acts.move(project, { branch: 'other' })).toMatchObject({ ok: false, why: 'in-the-way', paths: ['a.txt'] });
      expect([git('branch', '--show-current'), has('a.txt'), has('b.txt')]).toEqual(['main', 'mine\n', 'B\n']);
    });

    it('one only the remote has is made here, following it; a new one begins here; a name git does not take is said', async () => {
      const { project, git, acts } = setup({ 'a.txt': 'a\n' }, { remote: true });
      git('push', '-q', 'origin', 'main:theirs');
      git('fetch', '-q');
      expect(await acts.move(project, { branch: 'theirs', remote: 'origin' })).toMatchObject({ ok: true });
      expect(git('rev-parse', '--abbrev-ref', 'theirs@{upstream}')).toBe('origin/theirs');
      expect(await acts.move(project, { branch: '新 分支', create: true })).toMatchObject({ ok: false, why: 'name' });
      expect(await acts.move(project, { branch: 'main', create: true })).toMatchObject({ ok: false, why: 'taken' });
      expect(await acts.move(project, { branch: '修复/超时', create: true })).toMatchObject({ ok: true });
      expect((await acts.look(project))!.branch).toBe('修复/超时');
    });
  });

  describe('what a message is drafted from', () => {
    it('the changes chosen and no others, and the messages of the repository', async () => {
      const { project, put, pick, acts } = setup({ 'a.txt': lines(40), 'b.txt': 'b\n' });
      put('a.txt', lines(40, { 10: 'TEN', 30: 'THIRTY' }));
      put('b.txt', 'SECRET\n');
      const about = await acts.about(project, [pick('a.txt', { without: [stretch(30, 'THIRTY', 'line 30')] })]);
      expect(about.changes).toContain('+TEN');
      expect(about.changes).not.toContain('THIRTY');
      expect(about.changes).not.toContain('SECRET');
      expect(about.earlier).toEqual(['start']);
    });

    it('a branch since it left another: its commits\' words and all it changes, none of what the other did meanwhile', async () => {
      const { project, git, put, acts } = setup({ 'a.txt': 'a\n', 'b.txt': 'b\n' }, { remote: true });
      git('switch', '-qc', 'fix');
      put('a.txt', 'FIXED\n');
      git('commit', '-qam', 'Fix it\n\nBecause.');
      git('switch', '-q', 'main');
      put('b.txt', 'MEANWHILE\n');
      git('commit', '-qam', 'meanwhile');
      git('push', '-q');
      git('switch', '-q', 'fix');
      const { changes } = await acts.about(project, { remote: 'origin', base: 'main' });
      expect(changes).toMatch(/^Fix it\n\nBecause\./);
      expect(changes).toContain('+FIXED');
      expect(changes).not.toContain('MEANWHILE');
    });
  });

  describe('a folder that is no repository', () => {
    it('is none', async () => {
      const { root, acts } = setup({ 'a.txt': 'a\n' });
      const plain = join(root, 'plain');
      mkdirSync(plain);
      expect(await acts.look(plain)).toBeUndefined();
      expect(await acts.branches(plain)).toBeUndefined();
      await expect(acts.commit(plain, [], 'x')).rejects.toThrow('not a git repository');
    });
  });
}
