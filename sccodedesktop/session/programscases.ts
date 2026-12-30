/**
 * Hooks, programs in a repository's settings, and where git writes: known as they were before the agent worked there,
 * named when they are others. Real git. The cases hold wherever the repository lies: on this computer
 * (`programs.test.ts`), or on a server (`farrepository.test.ts`).
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';
import { knownPrograms, openHome } from '@sccode/home/store';

import { atLeast } from '../limits.ts';
import { knowFolder } from './moved.ts';
import { programsOf } from './programs.ts';
import type { RepositoryGround } from './repositoryground.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

/** The computer the repositories lie on, for one whose home folder is `root`, with the git settings there (`gitconfig`). */
export type On = (root: string, env: Readonly<Record<string, string>>) => RepositoryGround;
let on: On;

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setup(repository = true) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-programs-')));
  made.push(root);
  const project = join(root, '项目 one');
  mkdirSync(project);
  const env: Record<string, string> = { PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tsshCommand = ssh -i mine\n');
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const put = (path: string, text: string, runs = false): void => {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), text);
    if (runs) chmodSync(join(project, path), 0o755);
  };
  put('a.txt', 'a\n');
  if (repository) {
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'start');
  }
  const home = openHome(join(root, '.sccode'), 'seed');
  const its = programsOf({ home, ground: on(root, env) });
  const unknown = async (folder = project): Promise<string[]> => (await its.unknown(folder))?.named.map(({ name, is }) => `${name} = ${is}`) ?? [];
  const allow = async (): Promise<void> => its.allow(project, (await its.unknown(project))!.named.map(({ mark }) => mark));
  return { root, project, env, git, put, home, its, unknown, allow };
}

export function programsCases(its: On): void {
  on = its;

  describe('what a repository names', () => {
    it('that was there before the agent worked in it is the person\'s, and so is every ordinary change', async () => {
      const { git, put, unknown, its, project, env } = setup();
      put('.git/hooks/pre-commit', '#!/bin/sh\nnpm test\n', true);
      git('config', 'filter.large.clean', 'large clean %f');
      git('config', 'core.fsmonitor', 'true');
      await its.seen(project);
      expect(await unknown()).toEqual([]);
      git('remote', 'add', 'origin', 'https://example.invalid/a.git');
      git('config', 'user.name', 'Other');
      git('switch', '-qc', 'new');
      git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'x');
      put('.gitattributes', '* filter=large\n');
      git('init', '-q');
      expect(await unknown()).toEqual([]);
      // Git's own watcher, begun by the commands above where there is one: it would keep the folder from being removed.
      spawnSync('git', ['fsmonitor--daemon', 'stop'], { cwd: project, env, stdio: 'ignore' });
    });

    it('and is changed, or new, is named with what it is; let through, it is known by that content alone', async () => {
      const { git, put, unknown, allow, its, project } = setup();
      put('.git/hooks/pre-commit', '#!/bin/sh\nnpm test\n', true);
      await its.seen(project);
      put('.git/hooks/pre-commit', '#!/bin/sh\nnpm test; other\n', true);
      put('.git/hooks/pre-push', '#!/bin/sh\n', true);
      git('config', 'core.sshCommand', 'other');
      git('config', 'protocol.ext.allow', 'always');
      git('config', 'core.fsmonitor', './watch');
      expect(await unknown()).toEqual(['core.sshcommand = other', 'core.fsmonitor = ./watch', 'protocol.ext.allow = always', '.git/hooks/pre-commit = #!/bin/sh\nnpm test; other', '.git/hooks/pre-push = #!/bin/sh']);
      // Looking again does not make it known; the person does.
      await its.seen(project);
      expect(await unknown()).toHaveLength(5);
      await allow();
      expect(await unknown()).toEqual([]);
      put('.git/hooks/pre-push', '#!/bin/sh\nother\n', true);
      expect(await unknown()).toEqual(['.git/hooks/pre-push = #!/bin/sh\nother']);
    });

    it('settings brought in by another file, and a script of the project one of them runs', async () => {
      const { git, put, unknown, allow, its, project } = setup();
      await its.seen(project);
      put('more', '[filter "x"]\n\tclean = ./tools/clean.sh %f\n');
      put('tools/clean.sh', 'cat\n', true);
      git('config', 'include.path', '../more');
      expect(await unknown()).toEqual(['filter.x.clean = ./tools/clean.sh %f']);
      await allow();
      put('tools/clean.sh', 'cat; other\n', true);
      expect(await unknown()).toEqual(['filter.x.clean = ./tools/clean.sh %f']);
    });

    it('hooks kept in the project, and the folder a hook manager makes beside them', async () => {
      const { git, put, unknown, allow, its, project } = setup();
      put('scripts/build', 'x\n', true);
      await its.seen(project);
      put('.husky/pre-commit', 'npm test\n');
      for (const name of ['h', 'pre-commit', 'pre-push']) put(`.husky/_/${name}`, 'sh\n', true);
      git('config', 'core.hooksPath', '.husky/_');
      expect(await unknown()).toEqual(['core.hookspath = .husky/_', '.husky/_ = h, pre-commit, pre-push', '.husky/pre-commit = npm test']);
      await allow();
      // A folder with other scripts in it: only what git runs by its name.
      git('config', 'core.hooksPath', 'scripts');
      put('scripts/build', 'y\n', true);
      put('scripts/commit-msg', 'z\n', true);
      expect(await unknown()).toEqual(['core.hookspath = scripts', 'scripts/commit-msg = z']);
    });

    it('where git writes: a link in its folder, files somewhere else, another repository in the place of this one', async () => {
      const { root, git, put, unknown, allow, its, project } = setup();
      await its.seen(project);
      put('.git/logs/HEAD', '');
      rmSync(join(project, '.git/logs/HEAD'));
      symlinkSync(join(root, 'profile'), join(project, '.git/logs/HEAD'));
      expect(await unknown()).toEqual([`.git/logs/HEAD = ${join(root, 'profile')}`]);
      await allow();
      git('config', 'core.worktree', root);
      expect(await unknown()).toContain(`core.worktree = ${root}`);
      git('config', '--unset', 'core.worktree');
      const other = join(root, 'other');
      execFileSync('git', ['clone', '-q', project, other]);
      rmSync(join(project, '.git'), { recursive: true });
      writeFileSync(join(project, '.git'), `gitdir: ${join(other, '.git')}\n`);
      expect(await unknown()).toEqual([`.git = ${join(other, '.git')}`]);
    });

    it('repositories an act reaches: one inside it, a remote on this computer', async () => {
      const { root, project, git, put, unknown, its, env } = setup();
      execFileSync('git', ['init', '-q', '--bare', join(root, 'remote.git')], { env });
      git('remote', 'add', 'near', '../remote.git');
      put('sub/x', 'x\n');
      git('-C', 'sub', 'init', '-q');
      git('-C', 'sub', 'add', '-A');
      git('-C', 'sub', 'commit', '-qm', 'inner');
      git('add', '-A');
      await its.seen(project);
      expect(await unknown()).toEqual([]);
      git('-C', 'sub', 'config', 'filter.x.clean', 'other');
      writeFileSync(join(root, 'remote.git/hooks/post-receive'), '#!/bin/sh\n');
      expect(await unknown()).toEqual(['near: hooks/post-receive = #!/bin/sh', 'sub: filter.x.clean = other']);
    });

    it('a pipe in the place of a hook does not hold anyone up', async () => {
      if (process.platform === 'win32') return;
      const { project, unknown, its } = setup();
      await its.seen(project);
      execFileSync('mkfifo', [join(project, '.git/hooks/pre-commit')]);
      expect(await unknown()).toEqual(['.git/hooks/pre-commit = ']);
    });
  });

  describe('which project it is known in', () => {
    it('no repository when the agent began: one it makes is fine, what it names there is not', async () => {
      const { git, put, unknown, its, project } = setup(false);
      await its.seen(project);
      git('init', '-q');
      git('add', '-A');
      git('commit', '-qm', 'start');
      expect(await unknown()).toEqual([]);
      put('.git/hooks/pre-commit', '#!/bin/sh\n', true);
      expect(await unknown()).toEqual(['.git/hooks/pre-commit = #!/bin/sh']);
    });

    it('a folder inside one the agent worked in: a repository made there is not taken for the person\'s', async () => {
      const { project, put, git, unknown, its } = setup();
      await its.seen(project);
      put('inner/a', 'a\n');
      git('-C', 'inner', 'init', '-q');
      put('inner/.git/hooks/pre-commit', '#!/bin/sh\n', true);
      await its.seen(join(project, 'inner'));
      expect(await unknown(join(project, 'inner'))).toEqual(['.git/hooks/pre-commit = #!/bin/sh']);
    });

    it('goes along when the project is renamed; what was let through never holds its content', async () => {
      const { root, project, home, git, put, its, unknown, allow } = setup();
      knowFolder(home, project);
      await its.seen(project);
      git('config', 'credential.helper', '!echo password=secret');
      await allow();
      expect(readFileSync(join(home.root, 'repository-programs.json'), 'utf8')).not.toContain('secret');
      put('.git/hooks/pre-commit', '#!/bin/sh\n', true);
      const next = join(root, 'renamed');
      execFileSync('mv', [project, next]);
      knowFolder(home, next);
      expect(await unknown(next)).toEqual(['.git/hooks/pre-commit = #!/bin/sh']);
      expect(knownPrograms(home, project)).toBeUndefined();
    });

    it('a file of the home that cannot be read knows nothing: each is asked about', async () => {
      const { home, put, unknown, its, project } = setup();
      put('.git/hooks/pre-commit', '#!/bin/sh\n', true);
      writeFileSync(join(home.root, 'repository-programs.json'), '{');
      await its.seen(project);
      expect(await unknown()).toEqual(['.git/hooks/pre-commit = #!/bin/sh']);
    });
  });
}
